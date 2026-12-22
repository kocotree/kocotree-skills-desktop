import { expect, it } from "vitest";
import { createTosStorage } from "../src/services/tos";

const env = {
  S3_REGION: "cn-shanghai",
  S3_ENDPOINT: "https://tos-s3-cn-shanghai.ivolces.com",
  S3_BUCKET: "example-skills",
  S3_ACCESS_KEY_ID: "test",
  S3_SECRET_ACCESS_KEY: "test",
};

it("signs the public endpoint, preserving the package key and ticket TTL", async () => {
  const key = "packages/测试 +%/1.zip";
  const url = new URL(await createTosStorage(env).sign(key, 300));
  expect(url.origin).toBe("https://example-skills.tos-s3-cn-shanghai.volces.com");
  expect(decodeURIComponent(url.pathname)).toBe("/" + key);
  expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
  expect(url.searchParams.has("X-Amz-Signature")).toBe(true);
});

it("rejects incomplete or mismatched platform settings", () => {
  expect(() => createTosStorage({ ...env, S3_SECRET_ACCESS_KEY: "" })).toThrow();
  expect(() => createTosStorage({ ...env, S3_REGION: "cn-beijing" })).toThrow();
});
