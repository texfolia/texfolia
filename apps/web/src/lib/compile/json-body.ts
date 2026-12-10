import * as v from "valibot";

async function readLimitedText(request: Request, limit: number) {
  const reader = request.body?.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  while (reader) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(new Uint8Array(value));
  }
  return new Blob(chunks).text();
}

export async function readJsonBody<T>(
  request: Request,
  schema: v.GenericSchema<unknown, T>,
  limit = 4096,
): Promise<{ ok: true; data: T } | { ok: false; tooLarge: boolean }> {
  const text = await readLimitedText(request, limit);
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
