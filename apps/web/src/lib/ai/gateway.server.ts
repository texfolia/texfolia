import * as v from "valibot";

import type { RequestCost } from "#/lib/billing/metering";

import { AiError, type AiModel, aiModelSchema } from "./schema";

export type AiFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

const aiConfigSchema = v.object({
  accountId: v.pipe(v.string(), v.regex(/^[a-f0-9]{32}$/)),
  gatewayId: v.pipe(v.string(), v.regex(/^[a-zA-Z0-9_-]{1,64}$/)),
  apiToken: v.pipe(v.string(), v.minLength(1)),
  stripeKey: v.pipe(v.string(), v.minLength(1)),
  meterEventName: v.pipe(v.string(), v.minLength(1)),
  priceId: v.pipe(v.string(), v.startsWith("price_")),
});
export type AiConfig = v.InferOutput<typeof aiConfigSchema>;

export function parseAiConfig(
  values: Record<keyof AiConfig, string | undefined>,
): AiConfig {
  const parsed = v.safeParse(aiConfigSchema, values);
  if (!parsed.success)
    throw new AiError("The assistant is not configured. Try again later.", 503);
  return parsed.output;
}

export function aiConfig() {
  return parseAiConfig({
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
    gatewayId: process.env.CLOUDFLARE_AI_GATEWAY_ID,
    apiToken: process.env.CLOUDFLARE_AI_API_TOKEN,
    stripeKey: process.env.STRIPE_SECRET_KEY,
    meterEventName: process.env.STRIPE_AI_METER_EVENT_NAME,
    priceId: process.env.STRIPE_AI_PRICE_ID,
  });
}

async function cloudflareJson(
  config: Pick<AiConfig, "accountId" | "apiToken">,
  path: string,
  fetcher: AiFetch = fetch,
) {
  const response = await fetcher(
    `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/${path}`,
    {
      headers: { Authorization: `Bearer ${config.apiToken}` },
      signal: AbortSignal.timeout(15_000),
    },
  );
  if (!response.ok)
    throw new Error(`AI Gateway API returned ${response.status}`);
  return response.json();
}
const price = v.pipe(
  v.union([
    v.number(),
    v.pipe(v.string(), v.regex(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/)),
  ]),
  v.transform(Number),
  v.number(),
  v.finite(),
  v.minValue(0),
);
const catalogModel = v.object({
  id: v.string(),
  name: v.string(),
  pricing: v.object({
    prompt: price,
    completion: price,
    request: v.optional(price, 0),
    // Prompt-cache prices, where the provider has them.
    input_cache_read: v.optional(price),
    input_cache_write: v.optional(price),
  }),
  supported_parameters: v.array(v.string()),
  architecture: v.object({
    input_modalities: v.array(v.string()),
    output_modalities: v.array(v.string()),
  }),
});

const maxCatalogPages = 5;

// Cloudflare exposes the catalog in the documented OpenRouter marketplace format.
export async function fetchGatewayModels(
  config: Pick<AiConfig, "accountId" | "apiToken">,
  fetcher: AiFetch = fetch,
): Promise<AiModel[]> {
  const models: AiModel[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= maxCatalogPages; page++) {
    const json = await cloudflareJson(
      config,
      `ai/models/search?format=openrouter&per_page=100&page=${page}`,
      fetcher,
    );
    const result = v.parse(v.object({ data: v.array(v.unknown()) }), json);
    let newModels = 0;
    for (const item of result.data) {
      const parsed = v.safeParse(catalogModel, item);
      if (!parsed.success) continue;
      const model = parsed.output;
      if (seen.has(model.id)) continue;
      seen.add(model.id);
      newModels++;
      if (
        !model.supported_parameters.includes("tools") ||
        !model.supported_parameters.includes("max_tokens") ||
        model.pricing.request !== 0 ||
        !model.architecture.input_modalities.includes("text") ||
        !model.architecture.output_modalities.includes("text")
      )
        continue;
      models.push({
        id: model.id,
        name: model.name,
        inputPrice: model.pricing.prompt,
        outputPrice: model.pricing.completion,
        ...(model.pricing.input_cache_read === undefined
          ? {}
          : { cacheReadPrice: model.pricing.input_cache_read }),
        ...(model.pricing.input_cache_write === undefined
          ? {}
          : { cacheWritePrice: model.pricing.input_cache_write }),
      });
    }
    if (result.data.length !== 100 || newModels === 0) break;
  }
  return models.sort((a, b) => a.name.localeCompare(b.name));
}

/** How long a model's price or removal can take to reach the assistant. */
const catalogSeconds = 10 * 60;

type Catalog = { models: AiModel[]; expiresAt: number };
// Finished catalogs only: a Worker request cannot wait for another's fetch.
const catalogs = new Map<string, Catalog>();

// Survives isolates, which a quiet app starts for almost every request.
function sharedCatalogs() {
  return typeof caches === "undefined"
    ? undefined
    : // Only Workers have it, which the DOM types do not know.
      (caches as CacheStorage & { default?: Cache }).default;
}

const catalogSchema = v.object({
  models: v.array(aiModelSchema),
  expiresAt: v.number(),
});

/**
 * The models on offer, cached for ten minutes. Prices here only size
 * reservations; a request is charged what its Gateway log says.
 */
export async function gatewayModels(
  config: Pick<AiConfig, "accountId" | "apiToken">,
  {
    fetcher = fetch,
    cache = sharedCatalogs(),
    now = Date.now,
  }: {
    fetcher?: AiFetch;
    cache?: Pick<Cache, "match" | "put">;
    now?: () => number;
  } = {},
): Promise<AiModel[]> {
  const { accountId } = config;
  const local = catalogs.get(accountId);
  if (local && local.expiresAt > now()) return local.models;
  const url = `https://ai-models.texfolia.internal/${accountId}`;
  const stored = await cache
    ?.match(url)
    .then((response) => response?.json())
    .catch(() => undefined);
  const cached = v.safeParse(catalogSchema, stored);
  const shared = cached.success ? cached.output : undefined;
  if (shared && shared.expiresAt > now()) {
    catalogs.set(accountId, shared);
    return shared.models;
  }
  const catalog = {
    models: await fetchGatewayModels(config, fetcher),
    expiresAt: now() + catalogSeconds * 1000,
  };
  catalogs.set(accountId, catalog);
  await cache
    ?.put(
      url,
      Response.json(catalog, {
        headers: { "Cache-Control": `max-age=${catalogSeconds}` },
      }),
    )
    .catch(() => {});
  return catalog.models;
}

const gatewayLogSchema = v.object({
  success: v.literal(true),
  result: v.object({
    id: v.string(),
    model: v.string(),
    cost: v.optional(v.nullable(v.pipe(v.number(), v.finite(), v.minValue(0)))),
    tokens_in: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
    tokens_out: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
    provider: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(100))),
    duration: v.optional(v.pipe(v.number(), v.integer(), v.minValue(0))),
  }),
});

/** Prices metered requests from their AI Gateway logs for `reconcileAiUsage`. */
export function gatewayRequestCost(
  config: Pick<AiConfig, "apiToken">,
  fetcher: AiFetch = fetch,
): RequestCost {
  return async ({ logId, accountId, gatewayId }) => {
    const log = v.parse(
      gatewayLogSchema,
      await cloudflareJson(
        { accountId, apiToken: config.apiToken },
        `ai-gateway/gateways/${encodeURIComponent(gatewayId)}/logs/${encodeURIComponent(logId)}`,
        fetcher,
      ),
    ).result;
    if (log.id !== logId)
      throw new Error("Gateway returned a different log ID");
    return {
      model: log.model,
      cost: log.cost,
      tokensIn: log.tokens_in,
      tokensOut: log.tokens_out,
      provider: log.provider,
      durationMs: log.duration,
    };
  };
}
