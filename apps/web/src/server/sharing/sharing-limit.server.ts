import type { EmailDelivery } from "~/lib/email/delivery";

/**
 * Counts one sharing email against the sender's limit: 10 a minute, kept by
 * the SHARING_EMAILS rate limiter that email delivery carries. Taken whether
 * or not the address has an account, so the limit reveals nothing.
 */
export async function takeSharingEmail(
  email: EmailDelivery | undefined,
  userId: string,
) {
  if (!email?.limiter) return;
  const { success } = await email.limiter.limit({ key: userId });
  if (!success)
    throw new Error("You're sharing too quickly. Wait a minute and try again.");
}
