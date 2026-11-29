import * as v from "valibot";

export const maxOutputTokens = 2048;
export const aiPreferencesSchema = v.object({
  defaultModel: v.nullable(
    v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
  ),
  monthlyCapDollars: v.pipe(
    v.number(),
    v.finite(),
    v.minValue(0),
    v.maxValue(10_000),
    v.multipleOf(0.01),
  ),
});
export const aiModelSchema = v.object({
  id: v.string(),
  name: v.string(),
  inputPrice: v.pipe(v.number(), v.finite(), v.minValue(0)),
  outputPrice: v.pipe(v.number(), v.finite(), v.minValue(0)),
});
export type AiModel = v.InferOutput<typeof aiModelSchema>;
export const aiConfigurationSchema = v.object({
  enabled: v.boolean(),
  models: v.array(aiModelSchema),
  defaultModel: v.nullable(v.string()),
  monthlyCapDollars: v.number(),
  spentDollars: v.number(),
  reservedDollars: v.number(),
  needsReview: v.boolean(),
  pendingRequests: v.pipe(v.number(), v.integer(), v.minValue(0)),
});
export type AiConfiguration = v.InferOutput<typeof aiConfigurationSchema>;

export class AiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
