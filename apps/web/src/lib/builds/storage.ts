import { withBuckets } from "#/lib/storage/buckets";

import type { ObjectStore } from "./types";

export function artifactStore(bucket: R2Bucket): ObjectStore {
  const open: ObjectStore["open"] = async (key, offset = 0) => {
    const object = await bucket.get(
      key,
      offset ? { range: { offset } } : undefined,
    );
    return object ? { size: object.size, body: object.body } : null;
  };
  const createOptions = (key: string) => ({
    onlyIf: new Headers({ "If-None-Match": "*" }),
    httpMetadata: key.endsWith(".pdf")
      ? { contentType: "application/pdf" }
      : undefined,
  });
  return {
    open,
    async create(key, value) {
      return (await bucket.put(key, value, createOptions(key))) !== null;
    },
    remove: (key) => bucket.delete(key),
    async *keys(prefix, before) {
      let cursor: string | undefined;
      do {
        const page = await bucket.list({ prefix, cursor });
        for (const object of page.objects)
          if (before === undefined || object.uploaded.getTime() < before)
            yield object.key;
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
    },
  };
}

/**
 * Whether `key` names a saved output of one of the project's builds:
 * `projects/<project>/builds/<build>/<path>`, ending in `path` when one is given.
 */
export function isBuildFileKey(projectId: string, key: string, path?: string) {
  const prefix = `projects/${projectId}/builds/`;
  if (!key.startsWith(prefix)) return false;
  const [build, ...rest] = key.slice(prefix.length).split("/");
  if (!build || rest.length === 0) return false;
  // Locally the bucket is an S3 URL, where dot segments would leave the prefix.
  if (rest.some((segment) => !segment || segment === "." || segment === ".."))
    return false;
  return path === undefined || rest.join("/") === path;
}

/**
 * A finished build's saved output object, read in the Worker with optional
 * Range pass-through. Null when the key is not the project's or the output is
 * gone.
 */
export async function readBuildFileObject(
  projectId: string,
  key: string,
  options: {
    path?: string;
    bucket?: Pick<R2Bucket, "get">;
    range?: R2GetOptions["range"];
  } = {},
): Promise<R2ObjectBody | null> {
  if (!isBuildFileKey(projectId, key, options.path)) return null;
  const bucket =
    options.bucket ??
    withBuckets((await import("cloudflare:workers")).env).BUILD_ARTIFACTS;
  const object = await bucket.get(
    key,
    options.range ? { range: options.range } : undefined,
  );
  return object && "body" in object ? object : null;
}

/**
 * A finished build's saved output, read in the Worker. Saved outputs never
 * change, so access checks in the Worker are enough and no coordinator needs to
 * wake. Null when the key is not the project's or the output is gone.
 */
export async function readBuildFile(
  projectId: string,
  key: string,
  options: { path?: string; bucket?: Pick<R2Bucket, "get"> } = {},
) {
  return (await readBuildFileObject(projectId, key, options))?.body ?? null;
}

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
