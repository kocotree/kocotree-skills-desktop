import { createTosStorage } from "./tos";
import OSS from "ali-oss";
import { config } from "../config";

type OssClient = {
  put: (
    name: string,
    content: Buffer,
    options?: { mime?: string },
  ) => Promise<{
    res?: { headers?: Record<string, string> };
  }>;
  get: (name: string) => Promise<{ content: Buffer }>;
  delete: (name: string) => Promise<unknown>;
  signatureUrl: (
    name: string,
    options: { expires: number; method: "GET" },
  ) => string;
};

const clients = new Map<string, OssClient>();

function normalizeEndpoint(endpoint: string): string {
  return endpoint.replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

// During cutover, existing versions still carry the original OSS bucket.
const tos = config.storageDriver === "tos" ? createTosStorage() : undefined;
const writeBucket = tos ? process.env.S3_BUCKET! : config.ossBucket;

function getClient(bucket: string): OssClient {
  if ((!tos && config.storageDriver !== "aliyun-oss") || bucket !== config.ossBucket) {
    throw new Error("Unsupported storage driver or bucket");
  }
  if (!config.ossAccessKeyId || !config.ossAccessKeySecret) {
    throw new Error("OSS credentials are not configured");
  }
  const existing = clients.get(bucket);
  if (existing) {
    return existing;
  }

  const client = new OSS({
    region: config.ossRegion,
    endpoint: normalizeEndpoint(config.ossEndpoint),
    accessKeyId: config.ossAccessKeyId,
    accessKeySecret: config.ossAccessKeySecret,
    bucket,
    secure: true,
  }) as unknown as OssClient;
  clients.set(bucket, client);
  return client;
}

export const storageService = {
  bucket: writeBucket,

  async putObject(
    objectKey: string,
    content: Buffer,
    contentType = "application/zip",
    bucket = writeBucket,
  ): Promise<{ objectKey: string; etag: string | null }> {
    if (tos && bucket === writeBucket) return tos.put(objectKey, content, contentType);
    const result = await getClient(bucket).put(objectKey, content, {
      mime: contentType,
    });
    return {
      objectKey,
      etag:
        result.res?.headers?.etag?.replace(/"/g, "") || null,
    };
  },

  async getObject(
    objectKey: string,
    bucket = writeBucket,
  ): Promise<Buffer> {
    if (tos && bucket === writeBucket) return tos.get(objectKey);
    const result = await getClient(bucket).get(objectKey);
    return result.content;
  },

  async deleteObject(
    objectKey: string,
    bucket = writeBucket,
  ): Promise<void> {
    if (tos && bucket === writeBucket) return tos.delete(objectKey);
    await getClient(bucket).delete(objectKey);
  },

  async createSignedDownloadUrl(
    objectKey: string,
    expiresSeconds: number,
    bucket = writeBucket,
  ): Promise<string> {
    if (tos && bucket === writeBucket) return tos.sign(objectKey, expiresSeconds);
    return getClient(bucket).signatureUrl(objectKey, {
      expires: expiresSeconds,
      method: "GET",
    });
  },
};
