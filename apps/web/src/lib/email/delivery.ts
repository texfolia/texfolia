import * as v from "valibot";

const emailMessageSchema = v.object({
  to: v.pipe(v.string(), v.minLength(1)),
  subject: v.string(),
  html: v.string(),
  text: v.string(),
});
export type EmailMessage = v.InferOutput<typeof emailMessageSchema>;
export type DeliverEmail = (message: EmailMessage) => Promise<void>;

export const emailJobSchema = v.object({
  kind: v.literal("email"),
  message: emailMessageSchema,
});
export type EmailJob = v.InferOutput<typeof emailJobSchema>;

export type EmailDelivery = {
  baseURL: string;
  send: DeliverEmail;
};

export type EmailNotificationStatus = "queued" | "failed" | "none";

export async function sendEmail(
  {
    EMAIL,
    EMAIL_FROM,
    MAILPIT_URL,
  }: { EMAIL: SendEmail; EMAIL_FROM: string; MAILPIT_URL?: string },
  message: EmailMessage,
) {
  if (!MAILPIT_URL) {
    await EMAIL.send({ from: EMAIL_FROM, ...message });
    return;
  }
  // Local development delivers to Mailpit (compose.yaml) through its send API.
  const response = await fetch(new URL("/api/v1/send", MAILPIT_URL), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      From: { Email: EMAIL_FROM },
      To: [{ Email: message.to }],
      Subject: message.subject,
      HTML: message.html,
      Text: message.text,
    }),
  });
  if (!response.ok)
    throw new Error(`Mailpit refused the email (${response.status}).`);
}

export function createEmailDelivery(
  queue: Pick<Queue<EmailJob>, "send"> | undefined,
  baseURL: string | undefined,
): EmailDelivery | undefined {
  if (!queue || !baseURL) return undefined;
  return {
    baseURL,
    async send(message) {
      await queue.send({ kind: "email", message });
    },
  };
}
