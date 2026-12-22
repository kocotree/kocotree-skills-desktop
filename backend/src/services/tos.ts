import { S3Client, GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export function createTosStorage(env = process.env) {
  const { S3_BUCKET: Bucket, S3_ENDPOINT: endpoint, S3_REGION: region,
    S3_ACCESS_KEY_ID: accessKeyId, S3_SECRET_ACCESS_KEY: secretAccessKey } = env;
  if (!Bucket || !region || !accessKeyId || !secretAccessKey ||
      endpoint !== `https://tos-s3-${region}.ivolces.com` || !/^[a-z0-9-]+$/.test(region)) {
    throw new Error("Invalid TOS configuration");
  }
  const options = {
    region, credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: "WHEN_REQUIRED" as const,
    responseChecksumValidation: "WHEN_REQUIRED" as const,
  };
  const internal = new S3Client({ ...options, endpoint });
  const external = new S3Client({ ...options, endpoint: `https://tos-s3-${region}.volces.com` });
  return {
    async put(Key: string, Body: Buffer, ContentType: string) {
      const result = await internal.send(new PutObjectCommand({ Bucket, Key, Body, ContentType }));
      return { objectKey: Key, etag: result.ETag?.replace(/"/g, "") ?? null };
    },
    async get(Key: string) {
      const result = await internal.send(new GetObjectCommand({ Bucket, Key }));
      if (!result.Body) throw new Error("Empty TOS response");
      return Buffer.from(await result.Body.transformToByteArray());
    },
    async delete(Key: string) {
      await internal.send(new DeleteObjectCommand({ Bucket, Key }));
    },
    sign(Key: string, expiresIn: number) {
      return getSignedUrl(external, new GetObjectCommand({ Bucket, Key }), { expiresIn });
    },
  };
}
