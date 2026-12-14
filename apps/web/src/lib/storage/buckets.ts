import { s3Bucket } from "./s3-bucket";

type BucketEnv = Pick<Env, "SOURCES" | "BUILD_ARTIFACTS">;

// The compiler's names for the same settings.
type R2Settings = {
  R2_ACCOUNT_ID?: string;
  R2_ACCESS_KEY_ID?: string;
  R2_SECRET_ACCESS_KEY?: string;
  SOURCES_BUCKET?: string;
  ARTIFACTS_BUCKET?: string;
};

const cache = new WeakMap<object, object>();

export function r2Endpoint(accountId: string): string {
  if (/^https?:\/\//i.test(accountId)) return accountId;
  return `https://${accountId}.r2.cloudflarestorage.com`;
}

/**
 * The env with its buckets on the R2 S3 API when R2_ACCOUNT_ID is set, as in
 * local development where MinIO holds what the compiler reads. In production
 * the R2 bindings serve the same buckets.
 */
export function withBuckets<E extends BucketEnv>(env: E): E {
  const settings = env as E & R2Settings;
  if (!settings.R2_ACCOUNT_ID) return env;
  const cached = cache.get(env);
  if (cached) return cached as E;
  const {
    R2_ACCESS_KEY_ID: accessKeyId,
    R2_SECRET_ACCESS_KEY: secretAccessKey,
  } = settings;
  if (!accessKeyId || !secretAccessKey)
    throw new Error(
      "Set R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY with R2_ACCOUNT_ID",
    );
  const endpoint = r2Endpoint(settings.R2_ACCOUNT_ID);
  const bucket = (name: string) =>
    s3Bucket({
      endpoint,
      accessKeyId,
      secretAccessKey,
      region: "auto",
      bucket: name,
    });
  const wrapped = {
    ...env,
    SOURCES: bucket(settings.SOURCES_BUCKET || "texfolia-sources"),
    BUILD_ARTIFACTS: bucket(
      settings.ARTIFACTS_BUCKET || "texfolia-compilations",
    ),
  };
  cache.set(env, wrapped);
  return wrapped;
}
