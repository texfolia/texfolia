import * as v from "valibot";

export const maxOutputTokens = 2048;
// Valibot multipleOf uses %, which rejects most decimal amounts (25 % 0.01 !== 0).
export const dollarCapSchema = v.pipe(
  v.number(),
  v.finite(),
  v.minValue(0),
  v.maxValue(10_000),
  v.check(
    (dollars) => Math.abs(dollars * 100 - Math.round(dollars * 100)) < 1e-6,
    "Enter an amount in whole cents.",
  ),
);
export const aiPreferencesSchema = v.object({
  defaultModel: v.nullable(
    v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
  ),
  monthlyCapDollars: dollarCapSchema,
});
export const aiModelSchema = v.object({
  id: v.string(),
  name: v.string(),
  inputPrice: v.pipe(v.number(), v.finite(), v.minValue(0)),
  outputPrice: v.pipe(v.number(), v.finite(), v.minValue(0)),
  /** Per prompt-cache token, where the catalog lists it. */
  cacheReadPrice: v.optional(v.pipe(v.number(), v.finite(), v.minValue(0))),
  cacheWritePrice: v.optional(v.pipe(v.number(), v.finite(), v.minValue(0))),
});
export type AiModel = v.InferOutput<typeof aiModelSchema>;
export const aiConfigurationSchema = v.object({
  enabled: v.boolean(),
  /** Why the assistant is off for this user here, such as an organization control. */
  disabledReason: v.optional(v.nullable(v.string()), null),
  /** The organization paying here, and whether its admins see private chat titles. */
  organization: v.optional(
    v.nullable(
      v.object({ name: v.string(), privateChatTitlesVisible: v.boolean() }),
    ),
    null,
  ),
  models: v.array(aiModelSchema),
  prepaidPricing: v.optional(
    v.object({
      routingFeeBps: v.number(),
      modelRoutingFeeBps: v.optional(v.record(v.string(), v.number())),
      markupBps: v.number(),
    }),
  ),
  defaultModel: v.nullable(v.string()),
  monthlyCapDollars: v.number(),
  spentDollars: v.number(),
  reservedDollars: v.number(),
  needsReview: v.boolean(),
  pendingRequests: v.pipe(v.number(), v.integer(), v.minValue(0)),
});
export type AiConfiguration = v.InferOutput<typeof aiConfigurationSchema>;

/** Why a model cannot be used where an organization limits models. */
export function modelNotAllowedMessage(
  model: string,
  organization = "Your organization",
) {
  return `${organization} doesn't allow ${model} in its projects. Choose an allowed model, or ask an organization owner or admin to allow this one.`;
}

export class AiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
