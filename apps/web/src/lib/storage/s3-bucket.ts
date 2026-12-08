import { AwsClient } from "aws4fetch";

import { mapLimit } from "#/lib/map-limit";

export type S3BucketConfig = {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  bucket: string;
};

type Body = Parameters<R2Bucket["put"]>[1];

const xmlEntities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};
const xmlText = (value: string) =>
  value.replace(
    /&(amp|lt|gt|quot|apos);/g,
    (_, name: string) => xmlEntities[name]!,
  );
const xmlTag = (xml: string, tag: string) =>
  new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)?.[1];

function objectHead(
  key: string,
  headers: Headers,
  size: number,
  uploaded = new Date(headers.get("Last-Modified") ?? Date.now()),
): R2Object {
  const httpEtag = headers.get("ETag") ?? "";
  const contentType = headers.get("Content-Type") ?? undefined;
  return {
    key,
    version: "",
    size,
    etag: httpEtag.replaceAll('"', ""),
    httpEtag,
    uploaded,
    httpMetadata: contentType ? { contentType } : {},
    customMetadata: {},
    checksums: { toJSON: () => ({}) },
    storageClass: "Standard",
    writeHttpMetadata(target) {
      if (contentType) target.set("Content-Type", contentType);
    },
  };
}

/**
 * A bucket on any S3 API, such as MinIO in local development, shaped like the
 * R2 binding it stands in for. It covers what the app calls: whole and offset
 * reads, plain and create-only writes, deletes, and paged listing.
 */
export function s3Bucket(config: S3BucketConfig): R2Bucket {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region,
    service: "s3",
  });
  const root = new URL(
    `${encodeURIComponent(config.bucket)}/`,
    config.endpoint.endsWith("/") ? config.endpoint : `${config.endpoint}/`,
  );
  const objectUrl = (key: string) =>
    new URL(key.split("/").map(encodeURIComponent).join("/"), root);
  const send = async (url: URL, init: RequestInit, allowed: number[] = []) => {
    const response = await client.fetch(url, init);
    if (!response.ok && !allowed.includes(response.status))
      throw new Error(
        `S3 ${init.method ?? "GET"} ${url.pathname} returned ${response.status}: ${await response.text()}`,
      );
    return response;
  };

  const bucket = {
    async get(key: string, options?: R2GetOptions) {
      let rangeHeader: string | undefined;
      const range = options?.range;
      if (range instanceof Headers) {
        rangeHeader = range.get("Range") ?? undefined;
      } else if (range && "suffix" in range && range.suffix !== undefined) {
        rangeHeader = `bytes=-${range.suffix}`;
      } else if (range && "offset" in range && range.offset !== undefined) {
        const end =
          "length" in range && range.length !== undefined
            ? range.offset + range.length - 1
            : "";
        rangeHeader = `bytes=${range.offset}-${end}`;
      }
      const response = await send(
        objectUrl(key),
        { headers: rangeHeader ? { Range: rangeHeader } : {} },
        [404],
      );
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      const contentRange = response.headers.get("Content-Range");
      const rangeMatch = contentRange?.match(/^bytes (\d+)-(\d+)\/(\d+)$/);
      const total =
        rangeMatch?.[3] ??
        contentRange?.split("/")[1] ??
        response.headers.get("Content-Length");
      const resolvedRange = rangeMatch
        ? {
            offset: Number(rangeMatch[1]),
            length: Number(rangeMatch[2]) - Number(rangeMatch[1]) + 1,
          }
        : undefined;
      const object: R2ObjectBody = Object.assign(
        objectHead(key, response.headers, Number(total)),
        {
          ...(resolvedRange ? { range: resolvedRange } : {}),
          body: response.body!,
          get bodyUsed() {
            return response.bodyUsed;
          },
          arrayBuffer: () => response.arrayBuffer(),
          bytes: () => response.bytes(),
          text: () => response.text(),
          json: <T>() => response.json<T>(),
          blob: () => response.blob(),
        },
      );
      return object;
    },

    async put(key: string, value: Body, options?: R2PutOptions) {
      // S3 needs the length up front, so a stream is read in full first.
      const bytes = new Uint8Array(
        await new Response(value as BodyInit | null).arrayBuffer(),
      );
      const headers = new Headers();
      const metadata = options?.httpMetadata;
      if (metadata && !(metadata instanceof Headers) && metadata.contentType)
        headers.set("Content-Type", metadata.contentType);
      if (options?.onlyIf instanceof Headers)
        for (const name of ["If-None-Match", "If-Match"]) {
          const condition = options.onlyIf.get(name);
          if (condition) headers.set(name, condition);
        }
      const response = await send(
        objectUrl(key),
        { method: "PUT", headers, body: bytes },
        [412],
      );
      await response.body?.cancel();
      if (response.status === 412) return null;
      return objectHead(key, response.headers, bytes.byteLength, new Date());
    },

    async delete(keys: string | string[]) {
      await mapLimit(
        typeof keys === "string" ? [keys] : keys,
        8,
        async (key) => {
          const response = await send(
            objectUrl(key),
            { method: "DELETE" },
            [404],
          );
          await response.body?.cancel();
        },
      );
    },

    async list(options?: R2ListOptions) {
      const url = new URL(root);
      url.searchParams.set("list-type", "2");
      url.searchParams.set("encoding-type", "url");
      if (options?.prefix) url.searchParams.set("prefix", options.prefix);
      if (options?.cursor)
        url.searchParams.set("continuation-token", options.cursor);
      if (options?.limit)
        url.searchParams.set("max-keys", String(options.limit));
      const xml = await (await send(url, {})).text();
      const objects = [
        ...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g),
      ].map(([, entry]) =>
        objectHead(
          decodeURIComponent(xmlTag(entry!, "Key")!.replaceAll("+", " ")),
          new Headers({ ETag: xmlText(xmlTag(entry!, "ETag") ?? "") }),
          Number(xmlTag(entry!, "Size")),
          new Date(xmlTag(entry!, "LastModified")!),
        ),
      );
      const cursor = xmlTag(xml, "NextContinuationToken");
      return xmlTag(xml, "IsTruncated") === "true" && cursor
        ? {
            objects,
            truncated: true as const,
            cursor: xmlText(cursor),
            delimitedPrefixes: [],
          }
        : { objects, truncated: false as const, delimitedPrefixes: [] };
    },
  };
  // The app never calls the rest of R2Bucket (head, multipart uploads).
  return bucket as unknown as R2Bucket;
}
