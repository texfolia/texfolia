/** AI usage is stored and metered in billionths of a US dollar. */
export const nanoDollars = 1_000_000_000;

/** A billing refusal whose message is safe to show, with its HTTP status. */
export class BillingError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
