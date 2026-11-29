import { z } from "zod";

export * from "./messages";

export const emailMessageSchema = z.object({
  to: z.string().min(1),
  subject: z.string(),
  html: z.string(),
  text: z.string(),
});
export type EmailMessage = z.infer<typeof emailMessageSchema>;
export type DeliverEmail = (message: EmailMessage) => Promise<void>;

export const emailJobSchema = z.object({
  kind: z.literal("email"),
  message: emailMessageSchema,
});
export type EmailJob = z.infer<typeof emailJobSchema>;

export type EmailDelivery = {
  baseURL: string;
  send: DeliverEmail;
};

export type EmailNotificationStatus = "queued" | "failed" | "none";

export async function sendEmail(
  { EMAIL, EMAIL_FROM }: { EMAIL: SendEmail; EMAIL_FROM: string },
  message: EmailMessage,
) {
  await EMAIL.send({ from: EMAIL_FROM, ...message });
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
