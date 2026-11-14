import "server-only";
import { S3Client } from "@aws-sdk/client-s3";

let client: S3Client | null = null;

export function getR2Client() {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const endpoint = process.env.R2_ENDPOINT || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : "");
  if (!accountId || !accessKeyId || !secretAccessKey || !endpoint) {
    throw new Error("Private file storage is not configured.");
  }
  if (!client) {
    client = new S3Client({
      region: "auto",
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });
  }
  return client;
}

export function getR2BucketName() {
  const name = process.env.R2_BUCKET_NAME;
  if (!name) throw new Error("Private file bucket is not configured.");
  return name;
}
