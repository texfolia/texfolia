import { describe, expect, mock, test } from "bun:test";

import * as v from "valibot";

void mock.module("cloudflare:workers", () => ({ env: {} }));
const { agentModel, agentModels, catalogPageSchema } =
  await import("./catalog");

/*
 * Shaped after the documented response. This checks how Texfolia reads that
 * document, and is no evidence that the live API behaves the same.
 * https://developers.cloudflare.com/api/ai-gateway/models/methods/list/
 */
const unit = "one million tokens";
const entry = {
  model_id: "@cf/vendor/model",
  name: "Model",
  modality: "text-generation",
  pinned: false,
  tags: ["Tool Calling"],
  pricing: null,
  context_length: 100_000,
  max_output_tokens: 8000,
  request_formats: ["openai"],
  model_providers: [
    {
      provider: "workers-ai",
      byok_only: false,
      pricing: { input_tokens: 0.35, output_tokens: 0.75 },
      rates: [
        {
          key: null,
          label: null,
          rates: [
            { key: "input_tokens", label: "Input", unit, value: 0.35 },
            { key: "output_tokens", label: "Output", unit, value: 0.75 },
          ],
        },
      ],
    },
  ],
};
const provider = entry.model_providers[0]!;
const page = (result: unknown[]) => ({
  success: true,
  errors: [],
  messages: [],
  result,
  result_info: { count: 1, page: 1, per_page: 100, total_count: 1 },
});
const read = (change: object = {}, markup = 20) =>
  agentModel(
    v.parse(catalogPageSchema, page([{ ...entry, ...change }])).result[0]!,
    markup,
  );

describe("model catalog", () => {
  test("reads limits and marks up provider prices", () => {
    expect(read()).toEqual({
      id: "@cf/vendor/model",
      label: "Model",
      pinned: false,
      contextLength: 100_000,
      outputLimit: 8000,
      rates: {
        inputNanosPerMillion: 420_000_000,
        outputNanosPerMillion: 900_000_000,
      },
    });
    expect(read({ max_output_tokens: null })).toMatchObject({
      outputLimit: 50_000,
    });
    expect(
      read({
        model_providers: [
          { ...provider, discounted_pricing: { input_tokens: 0.1 } },
        ],
      }),
    ).toMatchObject({ rates: { inputNanosPerMillion: 120_000_000 } });
  });

  test("says why a model cannot be used", () => {
    const priced = (pricing: object) => ({
      model_providers: [{ ...provider, pricing }],
    });
    for (const [change, reason] of [
      [{ modality: "text-to-image" }, "not a text model"],
      [{ tags: [] }, "does not call tools"],
      [{ request_formats: ["anthropic"] }, "OpenAI-style"],
      [{ context_length: null }, "context length"],
      [{ model_providers: null }, "not served by Workers AI"],
      [
        { model_providers: [{ ...provider, byok_only: true }] },
        "not served by Workers AI",
      ],
      [priced({ input_tokens: 1 }), "not priced"],
      [
        priced({ input_tokens: 1, output_tokens: 1, requests: 1 }),
        "not priced",
      ],
      [{ model_providers: [{ ...provider, rates: null }] }, "per million"],
    ] as const)
      expect(read(change)).toContain(reason);
  });

  test("rejects a response that breaks the contract", () => {
    for (const broken of [
      { ...page([entry]), success: false },
      page([{ ...entry, model_id: undefined }]),
      page([{ ...entry, context_length: "100k" }]),
      { success: true, result: [entry] },
    ])
      expect(v.is(catalogPageSchema, broken)).toBe(false);
  });

  test("lists pinned models first", () => {
    const { result } = v.parse(
      catalogPageSchema,
      page([
        { ...entry, model_id: "b" },
        { ...entry, model_id: "a" },
        { ...entry, model_id: "c", pinned: true },
        { ...entry, model_id: "d", tags: [] },
      ]),
    );
    expect(agentModels(result, 0).map(({ id }) => id)).toEqual(["c", "a", "b"]);
  });
});
