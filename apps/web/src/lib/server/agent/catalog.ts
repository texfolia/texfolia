import {
  AGENT_MARKUP_PERCENT,
  CLOUDFLARE_ACCOUNT_ID,
  CLOUDFLARE_AI_API_TOKEN,
  CLOUDFLARE_API_URL,
  ORIGIN,
} from "$app/env/private";
import * as v from "valibot";

const catalogPage = v.object({
  success: v.literal(true),
  result: v.array(v.unknown()),
  result_info: v.object({
    total_count: v.pipe(v.number(), v.integer(), v.minValue(0)),
  }),
});

const usd = v.pipe(v.number(), v.finite(), v.minValue(0));
const modelSchema = v.object({
  model_id: v.pipe(v.string(), v.regex(/^@cf\/[^/]+\/[^/]+$/)),
  name: v.string(),
  pinned: v.boolean(),
  tags: v.array(v.string()),
  context_length: v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  max_output_tokens: v.nullish(
    v.pipe(v.number(), v.safeInteger(), v.minValue(1)),
  ),
  request_formats: v.array(v.string()),
  model_providers: v.array(
    v.object({
      provider: v.string(),
      byok_only: v.optional(v.boolean()),
      pricing: v.record(v.string(), v.unknown()),
      discounted_pricing: v.optional(v.record(v.string(), v.unknown())),
    }),
  ),
});

const tokenPrices = v.strictObject({ input_tokens: usd, output_tokens: usd });

export async function agentCatalog() {
  if (!CLOUDFLARE_ACCOUNT_ID || !CLOUDFLARE_AI_API_TOKEN) return [];
  const cache = await caches.open("workers-ai-account-models");
  const cacheKey = new URL(
    `/_catalog/${encodeURIComponent(CLOUDFLARE_ACCOUNT_ID)}`,
    ORIGIN,
  );
  const cached = await cache.match(cacheKey);
  let entries: unknown[];
  if (cached) {
    entries = v.parse(v.array(v.unknown()), await cached.json());
  } else {
    entries = [];
    const url = new URL(
      `${CLOUDFLARE_API_URL}/accounts/${encodeURIComponent(CLOUDFLARE_ACCOUNT_ID)}/ai/models`,
    );
    url.searchParams.set("modality", "text-generation");
    url.searchParams.set("per_page", "100");
    for (let page = 1; ; page++) {
      url.searchParams.set("page", String(page));
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${CLOUDFLARE_AI_API_TOKEN}` },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok)
        throw new Error(`Workers AI catalog returned HTTP ${response.status}`);
      const result = v.parse(catalogPage, await response.json());
      entries.push(...result.result);
      if (entries.length >= result.result_info.total_count) break;
      if (result.result.length === 0)
        throw new Error("Workers AI catalog pagination was incomplete");
    }
    await cache.put(
      cacheKey,
      Response.json(entries, {
        headers: { "Cache-Control": "max-age=900" },
      }),
    );
  }

  const markup = 1 + AGENT_MARKUP_PERCENT / 100;
  return entries
    .flatMap((entry) => {
      const parsed = v.safeParse(modelSchema, entry);
      if (!parsed.success) return [];
      const model = parsed.output;
      if (
        !model.request_formats.includes("chat-completions") ||
        !model.tags.some((tag) => tag.toLowerCase() === "tool calling")
      )
        return [];
      const provider = model.model_providers.find(
        ({ provider, byok_only }) => provider === "workers-ai" && !byok_only,
      );
      if (!provider) return [];
      const prices = v.safeParse(tokenPrices, {
        ...provider.pricing,
        ...provider.discounted_pricing,
      });
      if (!prices.success) return [];
      const inputNanosPerMillion = Math.round(
        prices.output.input_tokens * 1_000_000_000 * markup,
      );
      const outputNanosPerMillion = Math.round(
        prices.output.output_tokens * 1_000_000_000 * markup,
      );
      if (
        ![inputNanosPerMillion, outputNanosPerMillion].every(
          Number.isSafeInteger,
        )
      )
        return [];
      return [
        {
          id: model.model_id,
          label: model.name,
          pinned: model.pinned,
          contextLength: model.context_length,
          outputLimit: Math.min(2048, model.max_output_tokens ?? 2048),
          rates: { inputNanosPerMillion, outputNanosPerMillion },
        },
      ];
    })
    .sort(
      (a, b) => Number(b.pinned) - Number(a.pinned) || a.id.localeCompare(b.id),
    );
}
