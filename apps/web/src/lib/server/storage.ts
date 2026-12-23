import { S3Client } from "@aws-sdk/client-s3";
import { env } from "cloudflare:workers";

export function createS3Client() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = env;
  if (
    !R2_ACCOUNT_ID ||
    !R2_ACCESS_KEY_ID ||
    !R2_SECRET_ACCESS_KEY ||
    !env.SOURCES_BUCKET ||
    !env.ARTIFACTS_BUCKET
  ) {
    throw new Error("Project storage is not configured.");
  }

  const customEndpoint = /^https?:\/\//i.test(R2_ACCOUNT_ID);
  return new S3Client({
    endpoint: customEndpoint
      ? R2_ACCOUNT_ID
      : `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    forcePathStyle: customEndpoint,
    region: "auto",
    credentials: {
      accessKeyId: R2_ACCESS_KEY_ID,
      secretAccessKey: R2_SECRET_ACCESS_KEY,
    },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}
