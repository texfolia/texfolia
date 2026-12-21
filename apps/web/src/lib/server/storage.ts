import { AwsClient } from "aws4fetch";

export interface ObjectBucket {
  get(key: string): Promise<{
    arrayBuffer(): Promise<ArrayBuffer>;
    text(): Promise<string>;
    contentType?: string;
  } | null>;
  put(
    key: string,
    value: string | ArrayBuffer | Uint8Array,
    opts?: { contentType?: string },
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

function r2Endpoint(accountId: string): string {
  return /^https?:\/\//i.test(accountId)
    ? accountId.replace(/\/+$/, "")
    : `https://${accountId}.r2.cloudflarestorage.com`;
}

function createS3Bucket(
  endpoint: string,
  bucket: string,
  client: AwsClient,
): ObjectBucket {
  const urlFor = (key: string) =>
    `${endpoint}/${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`;

  return {
    async get(key) {
      const res = await client.fetch(urlFor(key), { method: "GET" });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Storage GET ${key} failed (${res.status})`);
      const bytes = await res.arrayBuffer();
      const contentType = res.headers.get("content-type") ?? undefined;
      return {
        contentType,
        async arrayBuffer() {
          return bytes;
        },
        async text() {
          return new TextDecoder().decode(bytes);
        },
      };
    },
    async put(key, value, opts) {
      const body =
        typeof value === "string"
          ? value
          : value instanceof Uint8Array
            ? value
            : new Uint8Array(value);
      const headers: Record<string, string> = {};
      if (opts?.contentType) headers["content-type"] = opts.contentType;
      const res = await client.fetch(urlFor(key), {
        method: "PUT",
        body: body as BodyInit,
        headers,
      });
      if (!res.ok) throw new Error(`Storage PUT ${key} failed (${res.status})`);
    },
    async delete(key) {
      const res = await client.fetch(urlFor(key), { method: "DELETE" });
      if (!res.ok && res.status !== 404)
        throw new Error(`Storage DELETE ${key} failed (${res.status})`);
    },
  };
}

function wrapR2(bucket: R2Bucket): ObjectBucket {
  return {
    async get(key) {
      const obj = await bucket.get(key);
      if (!obj) return null;
      return {
        contentType: obj.httpMetadata?.contentType,
        arrayBuffer: () => obj.arrayBuffer(),
        text: () => obj.text(),
      };
    },
    async put(key, value, opts) {
      await bucket.put(
        key,
        value,
        opts?.contentType
          ? { httpMetadata: { contentType: opts.contentType } }
          : undefined,
      );
    },
    async delete(key) {
      await bucket.delete(key);
    },
  };
}

const memoryBuckets = new Map<
  string,
  Map<string, { bytes: Uint8Array; contentType?: string }>
>();

function createMemoryBucket(name: string): ObjectBucket {
  let store = memoryBuckets.get(name);
  if (!store) {
    store = new Map();
    memoryBuckets.set(name, store);
  }
  return {
    async get(key) {
      const entry = store.get(key);
      if (!entry) return null;
      return {
        contentType: entry.contentType,
        async arrayBuffer() {
          return entry.bytes.slice().buffer;
        },
        async text() {
          return new TextDecoder().decode(entry.bytes);
        },
      };
    },
    async put(key, value, opts) {
      const bytes =
        typeof value === "string"
          ? new TextEncoder().encode(value)
          : value instanceof Uint8Array
            ? value.slice()
            : new Uint8Array(value.slice(0));
      store.set(key, { bytes, contentType: opts?.contentType });
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

interface StorageSettings {
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  SOURCES_BUCKET?: string;
  ARTIFACTS_BUCKET?: string;
}

export function resolveBuckets(
  platformEnv?: Pick<
    NonNullable<App.Platform["env"]>,
    "SOURCES" | "BUILD_ARTIFACTS"
  >,
  settings: StorageSettings = {},
): {
  sources: ObjectBucket;
  artifacts: ObjectBucket;
} {
  const {
    R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY,
    SOURCES_BUCKET,
    ARTIFACTS_BUCKET,
  } = settings;
  if (R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY) {
    const client = new AwsClient({
      accessKeyId: R2_ACCESS_KEY_ID,
      secretAccessKey: R2_SECRET_ACCESS_KEY,
      region: "auto",
      service: "s3",
    });
    const endpoint = r2Endpoint(R2_ACCOUNT_ID);
    return {
      sources: createS3Bucket(
        endpoint,
        SOURCES_BUCKET || "texfolia-sources",
        client,
      ),
      artifacts: createS3Bucket(
        endpoint,
        ARTIFACTS_BUCKET || "texfolia-compilations",
        client,
      ),
    };
  }

  return {
    sources: platformEnv?.SOURCES
      ? wrapR2(platformEnv.SOURCES)
      : createMemoryBucket("sources"),
    artifacts: platformEnv?.BUILD_ARTIFACTS
      ? wrapR2(platformEnv.BUILD_ARTIFACTS)
      : createMemoryBucket("artifacts"),
  };
}
