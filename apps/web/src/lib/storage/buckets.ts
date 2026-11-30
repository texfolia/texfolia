import { s3Bucket } from "./s3-bucket";

type BucketEnv = Pick<Env, "SOURCES" | "BUILD_ARTIFACTS">;

// The compiler's names for the same settings.
type S3Settings = {
  S3_ENDPOINT_URL_S3?: string;
  S3_ACCESS_KEY_ID?: string;
  S3_SECRET_ACCESS_KEY?: string;
  S3_REGION?: string;
  SOURCES_BUCKET?: string;
  ARTIFACTS_BUCKET?: string;
};

const cache = new WeakMap<object, object>();

/**
 * The env with its buckets on the S3 API when S3_ENDPOINT_URL_S3 is set, as in local
 * development, where MinIO holds what the compiler reads. In production the
 * R2 bindings serve the same buckets.
 */
export function withBuckets<E extends BucketEnv>(env: E): E {
  const settings = env as E & S3Settings;
  if (!settings.S3_ENDPOINT_URL_S3) return env;
  const cached = cache.get(env);
  if (cached) return cached as E;
  const {
    S3_ACCESS_KEY_ID: accessKeyId,
    S3_SECRET_ACCESS_KEY: secretAccessKey,
  } = settings;
  if (!accessKeyId || !secretAccessKey)
    throw new Error(
      "Set S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY with S3_ENDPOINT_URL_S3",
    );
  const bucket = (name: string) =>
    s3Bucket({
      endpoint: settings.S3_ENDPOINT_URL_S3!,
      accessKeyId,
      secretAccessKey,
      region: settings.S3_REGION || "auto",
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
