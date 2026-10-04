import { S3Client } from "@aws-sdk/client-s3";

import { getServerEnv } from "@/lib/env";

/**
 * Server-only R2 (S3-compatible) client.
 * Prepared in Phase 00 and wired up in Phase 02, where `src/lib/media/storage.ts` became its only
 * caller. Credentials must never reach the browser bundle; `r2-boundary.test.ts` is what keeps
 * that true.
 */
export function getR2Client(): S3Client {
  const env = getServerEnv();
  return new S3Client({
    region: "auto",
    endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
    },
  });
}

export function getR2BucketName(): string {
  return getServerEnv().R2_BUCKET_NAME;
}
