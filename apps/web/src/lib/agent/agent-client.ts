import * as v from "valibot";

const errorSchema = v.object({ error: v.string() });

/** The server's message, or a general one. */
export function responseError(body: unknown, fallback: string) {
  const parsed = v.safeParse(errorSchema, body);
  return parsed.success ? parsed.output.error : fallback;
}

export async function readAgentResponse(
  response: Response,
  fallback: string,
): Promise<unknown> {
  const body: unknown = await response.json();
  if (!response.ok) throw new Error(responseError(body, fallback));
  return body;
}
