import * as v from "valibot";

import { readBoundedText } from "#/lib/read-bounded-text";

export async function readJsonBody<T>(
  request: Request,
  schema: v.GenericSchema<unknown, T>,
  limit = 4096,
): Promise<{ ok: true; data: T } | { ok: false; tooLarge: boolean }> {
  const text = await readBoundedText(request.body, limit);
  if (text === null) return { ok: false, tooLarge: true };
  try {
    const parsed = v.safeParse(schema, JSON.parse(text));
    return parsed.success
      ? { ok: true, data: parsed.output }
      : { ok: false, tooLarge: false };
  } catch {
    return { ok: false, tooLarge: false };
  }
}
