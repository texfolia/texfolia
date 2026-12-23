import { env } from "cloudflare:workers";
import * as v from "valibot";

import {
  type AgentTokenRates,
  markupPercentSchema,
} from "#lib/server/billing/pricing.ts";

/*
 * The documented response of `GET /accounts/{account_id}/ai/models`:
 * https://developers.cloudflare.com/api/ai-gateway/models/methods/list/
 */
const count = v.pipe(v.number(), v.integer(), v.minValue(0));
const price = v.pipe(v.number(), v.finite(), v.minValue(0));
const prices = v.nullable(v.record(v.string(), v.unknown()));

const modelSchema = v.object({
  model_id: v.pipe(v.string(), v.nonEmpty()),
  name: v.string(),
  modality: v.string(),
  pinned: v.boolean(),
  tags: v.array(v.string()),
  context_length: v.nullish(count),
  max_output_tokens: v.nullish(count),
  request_formats: v.nullish(v.array(v.string())),
  model_providers: v.nullish(
    v.array(
      v.object({
        provider: v.string(),
        byok_only: v.boolean(),
        pricing: prices,
        discounted_pricing: v.optional(prices),
        rates: v.nullable(
          v.array(
            v.object({
              key: v.nullable(v.string()),
              rates: v.array(
                v.object({
                  key: v.string(),
                  unit: v.nullable(v.string()),
                  value: price,
                }),
              ),
            }),
          ),
        ),
      }),
    ),
  ),
});

export const catalogPageSchema = v.object({
  success: v.literal(true),
  result: v.array(modelSchema),
  result_info: v.object({
    count,
    page: count,
    per_page: count,
    total_count: count,
  }),
});

type CatalogEntry = v.InferOutput<typeof modelSchema>;

export type AgentModel = {
  id: string;
  label: string;
  pinned: boolean;
  contextLength: number;
  outputLimit: number;
  rates: AgentTokenRates;
};

/** Only these two prices can be charged from what a model call reports. */
const tokenPrices = v.strictObject({
  input_tokens: price,
  output_tokens: price,
});
const perMillion = /\b(?:(?:one |1 ?)?million|1 ?M|1,?000,?000)\b/i;

/** The model as the agent can run and bill it, or why it cannot. */
export function agentModel(
  entry: CatalogEntry,
  markupPercent: number,
): AgentModel | string {
  if (entry.modality !== "text-generation") return "is not a text model";
  if (
    !entry.tags.some(
      (tag) => tag.toLowerCase().replaceAll(/[-_]/g, " ") === "tool calling",
    )
  )
    return "does not call tools";
  if (
    entry.request_formats &&
    !entry.request_formats.some(
      (format) => format === "openai" || format === "chat-completions",
    )
  )
    return "does not accept OpenAI-style requests";
  if (!entry.context_length) return "has no known context length";

  const provider = entry.model_providers?.find(
    ({ provider, byok_only }) => provider === "workers-ai" && !byok_only,
  );
  if (!provider) return "is not served by Workers AI";
  const parsed = v.safeParse(tokenPrices, {
    ...provider.pricing,
    ...provider.discounted_pricing,
  });
  if (!parsed.success) return "is not priced by input and output tokens alone";
  const labelled = provider.rates?.flatMap(({ rates }) => rates) ?? [];
  for (const key of ["input_tokens", "output_tokens"])
    if (!perMillion.test(labelled.find((rate) => rate.key === key)?.unit ?? ""))
      return "does not state its prices per million tokens";

  const nanos = (usd: number) =>
    Math.round(usd * 1_000_000_000 * (1 + markupPercent / 100));
  const rates = {
    inputNanosPerMillion: nanos(parsed.output.input_tokens),
    outputNanosPerMillion: nanos(parsed.output.output_tokens),
  };
  if (!Object.values(rates).every(Number.isSafeInteger))
    return "has a price out of range";

  // The conversation and the reply share the window, so neither may fill it.
  const half = Math.floor(entry.context_length / 2);
  return {
    id: entry.model_id,
    label: entry.name,
    pinned: entry.pinned,
    contextLength: entry.context_length,
    outputLimit: Math.min(entry.max_output_tokens || half, half),
    rates,
  };
}

/** Orders models as Cloudflare asks clients to: pinned ones first. */
export function agentModels(entries: CatalogEntry[], markupPercent: number) {
  const models: AgentModel[] = [];
  for (const entry of entries) {
    const model = agentModel(entry, markupPercent);
    if (typeof model === "string")
      console.debug(`Agent catalog: ${entry.model_id} ${model}`);
    else models.push(model);
  }
  return models.sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || a.id.localeCompare(b.id),
  );
}

async function fetchCatalog(accountId: string, token: string) {
  const entries: CatalogEntry[] = [];
  const url = new URL(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/models`,
  );
  url.searchParams.set("modality", "text-generation");
  url.searchParams.set("per_page", "100");
  for (let page = 1; ; page++) {
    url.searchParams.set("page", String(page));
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok)
      throw new Error(`Workers AI catalog returned HTTP ${response.status}`);
    const { result, result_info } = v.parse(
      catalogPageSchema,
      await response.json(),
    );
    entries.push(...result);
    if (entries.length >= result_info.total_count) return entries;
    if (!result.length)
      throw new Error("Workers AI catalog pagination was incomplete");
  }
}

/**
 * The models an agent can use, from Cloudflare's catalog for this account. The
 * model menu, the check before a run and its billing all read this list.
 */
export async function agentCatalog(): Promise<AgentModel[]> {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  const token = env.CLOUDFLARE_AI_API_TOKEN;
  if (!accountId || !token) return [];
  const cache = await caches.open("workers-ai-account-models");
  const cacheKey = new URL(
    `/_catalog/${encodeURIComponent(accountId)}`,
    env.ORIGIN,
  ).href;
  const cached = await cache.match(cacheKey);
  let entries;
  if (cached) {
    entries = v.parse(v.array(modelSchema), await cached.json());
  } else {
    entries = await fetchCatalog(accountId, token);
    await cache.put(
      cacheKey,
      Response.json(entries, { headers: { "Cache-Control": "max-age=900" } }),
    );
  }
  return agentModels(
    entries,
    v.parse(markupPercentSchema, env.AGENT_MARKUP_PERCENT),
  );
}
