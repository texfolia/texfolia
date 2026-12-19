import type { ObjectStore } from "~/lib/builds/types";
import { withBuckets } from "~/server/storage/buckets";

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
