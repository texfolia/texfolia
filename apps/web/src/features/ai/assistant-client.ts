import * as v from "valibot";

const errorSchema = v.object({ error: v.string() });

/** The server's message, or a general one. */
export function responseError(body: unknown, fallback: string) {
  const parsed = v.safeParse(errorSchema, body);
  return parsed.success ? parsed.output.error : fallback;
}

export function failureMessage(failure: unknown, fallback: string) {
  return failure instanceof Error ? failure.message : fallback;
}

export async function readAssistantResponse(
  response: Response,
  fallback: string,
): Promise<unknown> {
  const body: unknown = await response.json();
  if (!response.ok) throw new Error(responseError(body, fallback));
  return body;
}
