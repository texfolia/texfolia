import { createSerializationAdapter } from "@tanstack/react-router";

/** Refuses a request, for a reason to show the person who made it. */
export class RequestError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "RequestError";
  }
}

/** Lets the browser tell a refusal apart from a failure. */
export const requestErrorAdapter = createSerializationAdapter({
  key: "request-error",
  test: (value) => value instanceof RequestError,
  toSerializable: ({ status, message }) => ({ status, message }),
  fromSerializable: ({ status, message }) => new RequestError(status, message),
});

/** The reason a request was refused, or a fallback for other failures. */
export function requestErrorMessage(cause: unknown, fallback: string) {
  return cause instanceof RequestError ? cause.message : fallback;
}
