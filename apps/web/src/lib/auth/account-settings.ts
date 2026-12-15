import * as v from "valibot";

/**
 * Settings the server owns on a user, organization, or member: prepaid
 * auto-refill and AI controls. Kept off the client and out of session cookies.
 */
export const accountSettingsField = {
  type: "json",
  required: false,
  input: false,
  returned: false,
} as const;

const cents = v.pipe(v.number(), v.integer(), v.minValue(0));
const nanos = v.pipe(v.number(), v.integer(), v.minValue(0));

const refillSchema = v.object({
  thresholdCents: cents,
  amountCents: cents,
});

export const accountSettingsSchema = v.object({
  /** Automatic top-ups; null while off. */
  refill: v.optional(v.nullable(refillSchema), null),
  /** The card a manual top-up saved for automatic ones. */
  refillPaymentMethod: v.optional(v.nullable(v.string()), null),
  /** Off after an automatic top-up until the balance passes the threshold. */
  refillArmed: v.optional(v.boolean(), true),
  refillError: v.optional(v.nullable(v.string()), null),
  /** A user's default AI model. */
  aiModel: v.optional(v.nullable(v.string()), null),
  /** Monthly AI spend cap in nano-dollars; null for the default. */
  aiCapNanos: v.optional(v.nullable(nanos), null),
  /** An organization's: models members may use when it pays; null allows all. */
  aiAllowedModels: v.optional(v.nullable(v.array(v.string())), null),
  /** An organization's: whether admins see the titles of members' private chats. */
  aiChatTitlesVisible: v.optional(v.boolean(), false),
  /** A member's: whether the organization lets them use the assistant. */
  aiEnabled: v.optional(v.boolean(), true),
});

export type AccountSettings = v.InferOutput<typeof accountSettingsSchema>;

/** Reads a stored settings value; anything unreadable falls back to defaults. */
export function parseAccountSettings(value: unknown): AccountSettings {
  const parsed = v.safeParse(
    accountSettingsSchema,
    typeof value === "string" ? JSON.parse(value) : (value ?? {}),
  );
  return parsed.success ? parsed.output : v.parse(accountSettingsSchema, {});
}
