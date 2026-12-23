import { isHttpError } from "@sveltejs/kit";

/** The message a remote function rejected with, or a fallback for network failures. */
export function remoteErrorMessage(cause: unknown, fallback: string) {
  return isHttpError(cause) ? cause.body.message : fallback;
}
