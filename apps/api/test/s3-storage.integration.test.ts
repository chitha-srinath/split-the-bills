// The S3 provider against a real server. Skipped unless S3_ENDPOINT_TEST is set, e.g. to the VaultS3 in
// docker-compose.local.yml: S3_ENDPOINT_TEST=http://localhost:9000
import { randomUUID } from "node:crypto";
import { MAX_BILL_PHOTO_BYTES } from "@bill-splitter/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createS3Storage } from "../src/s3-storage.js";

const endpoint = process.env.S3_ENDPOINT_TEST;
const ORIGIN = "http://localhost:3000";
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(50)]);

describe.skipIf(!endpoint)("S3 photo storage against a real server", () => {
  const storage = createS3Storage({
    endpoint: endpoint ?? "http://unused",
    bucket: "splinzu-photos",
    region: "us-east-1",
    accessKey: "splinzu-local",
    secretKey: "splinzu-local-secret",
  });
  const key = `test/${randomUUID()}`;

  function upload(data: Buffer, change: Record<string, string> = {}) {
    const { url, fields } = storage.signUpload(key);
    const form = new FormData();
    for (const [name, value] of Object.entries({ ...fields, ...change })) form.set(name, value);
    form.set("file", new Blob([new Uint8Array(data)]));
    return fetch(url, { method: "POST", body: form, headers: { Origin: ORIGIN } });
  }

  beforeAll(() => storage.allowOrigins([ORIGIN]));
  afterAll(() => storage.delete(key));

  it("takes a browser upload, reports it, serves it by signed link and deletes it", async () => {
    const response = await upload(jpeg);
    expect(response.ok).toBe(true);
    expect(response.headers.get("access-control-allow-origin")).toBe(ORIGIN);

    const file = (await storage.find(key))!;
    expect(file).toMatchObject({ mime: "image/jpeg", bytes: jpeg.length });
    const link = storage.url(key, file.version);
    const served = await fetch(link);
    expect(served.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await served.arrayBuffer())).toEqual(jpeg);
    expect((await fetch(link.split("?")[0]!)).status).toBe(403);

    await storage.delete(key);
    expect(await storage.find(key)).toBeNull();
    await expect(storage.delete(key)).resolves.toBeUndefined();
  });

  it("refuses another key, another type and an oversized file", async () => {
    expect((await upload(jpeg, { key: "test/other" })).ok).toBe(false);
    expect((await upload(jpeg, { "Content-Type": "text/html" })).ok).toBe(false);
    expect((await upload(Buffer.alloc(MAX_BILL_PHOTO_BYTES + 1))).ok).toBe(false);
  });

  it("does not accept a file that isn't an image", async () => {
    expect((await upload(Buffer.from("<script>alert(1)</script>"))).ok).toBe(true);
    expect(await storage.find(key)).toBeNull();
  });
});
