import { S3Client } from "@aws-sdk/client-s3";
import { env } from "cloudflare:workers";

/** The S3 API client for project sources and builds, on R2 or MinIO alike. */
export function createS3Client() {
  const {
    S3_ENDPOINT,
    S3_REGION,
    S3_FORCE_PATH_STYLE,
    S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY,
  } = env;
  if (
    !S3_ENDPOINT ||
    !S3_REGION ||
    !S3_ACCESS_KEY_ID ||
    !S3_SECRET_ACCESS_KEY ||
    !env.SOURCES_BUCKET ||
    !env.ARTIFACTS_BUCKET
  ) {
    throw new Error("Project storage is not configured.");
  }
  return new S3Client({
    endpoint: S3_ENDPOINT,
    region: S3_REGION,
    forcePathStyle: S3_FORCE_PATH_STYLE === "true",
    credentials: {
      accessKeyId: S3_ACCESS_KEY_ID,
      secretAccessKey: S3_SECRET_ACCESS_KEY,
    },
    // R2 rejects the SDK's default CRC trailers on some operations.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}
