function resolveByteRange(
  object: Pick<R2ObjectBody, "size" | "range">,
): { start: number; end: number } | null {
  const range = object.range;
  if (!range || !Number.isFinite(object.size) || object.size <= 0) return null;
  if ("suffix" in range && range.suffix !== undefined) {
    const length = Math.min(range.suffix, object.size);
    if (length <= 0) return null;
    return { start: object.size - length, end: object.size - 1 };
  }
  if ("offset" in range) {
    const start = range.offset ?? 0;
    const length =
      "length" in range && range.length !== undefined
        ? range.length
        : object.size - start;
    const end = Math.min(object.size - 1, start + length - 1);
    if (start < 0 || end < start) return null;
    return { start, end };
  }
  return null;
}

/**
 * Wraps an R2 object in an HTTP response with `Content-Length`, `ETag`,
 * `Accept-Ranges`, `If-None-Match` (304), and `Range` (206) metadata.
 */
export function buildFileResponse(
  object: R2ObjectBody,
  baseHeaders: Record<string, string>,
  requestHeaders?: Headers,
) {
  const headers = new Headers(baseHeaders);
  headers.set("Accept-Ranges", "bytes");
  if (object.httpEtag) headers.set("ETag", object.httpEtag);
  const ifNoneMatch = requestHeaders?.get("If-None-Match");
  if (ifNoneMatch && object.httpEtag && ifNoneMatch === object.httpEtag) {
    void object.body.cancel();
    return new Response(null, { status: 304, headers });
  }
  const rangeHeader = requestHeaders?.get("Range");
  const resolved = rangeHeader ? resolveByteRange(object) : null;
  if (resolved) {
    headers.set(
      "Content-Range",
      `bytes ${resolved.start}-${resolved.end}/${object.size}`,
    );
    headers.set("Content-Length", String(resolved.end - resolved.start + 1));
    return new Response(object.body, { status: 206, headers });
  }
  if (Number.isFinite(object.size))
    headers.set("Content-Length", String(object.size));
  return new Response(object.body, { status: 200, headers });
}
