import { afterEach, describe, expect, it, vi } from "vitest";
import { createCloudinaryStorage } from "../src/photo-storage.js";

const storage = createCloudinaryStorage({
  cloudName: "my-cloud",
  apiKey: "key123",
  apiSecret: "s3cret",
});
const fetchMock = vi.spyOn(globalThis, "fetch");
afterEach(() => fetchMock.mockReset());

const uploaded = { format: "jpg", bytes: 9, width: 3, height: 2, version: 17 };

describe("Cloudinary photo storage", () => {
  it("signs a private, images-only upload without revealing the secret", () => {
    const { url, fields } = storage.signUpload("splinzu/receipts/1");
    expect(url).toBe("https://api.cloudinary.com/v1_1/my-cloud/image/upload");
    expect(fields).toMatchObject({
      public_id: "splinzu/receipts/1",
      type: "authenticated",
      allowed_formats: "jpg,png,webp",
      // Or a checked receipt could be swapped for a larger file while the signature lasts.
      overwrite: "false",
      signature: expect.stringMatching(/^[0-9a-f]{40}$/),
    });
    expect(JSON.stringify(fields)).not.toContain("s3cret");
  });

  it("reads an uploaded file's metadata, and reports a missing one as null", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(uploaded));
    expect(await storage.find("a")).toEqual({
      mime: "image/jpeg",
      bytes: 9,
      width: 3,
      height: 2,
      version: "17",
    });
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 404 }));
    expect(await storage.find("gone")).toBeNull();
  });

  it("links to a photo through a signed URL", () => {
    expect(storage.url("splinzu/receipts/1", "17")).toMatch(
      /^https:\/\/res\.cloudinary\.com\/my-cloud\/image\/authenticated\/s--[\w-]{8}--\/v17\/splinzu\/receipts\/1$/,
    );
  });

  it("treats an already deleted photo as deleted, and surfaces real failures", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ result: "not found" }));
    await expect(storage.delete("gone")).resolves.toBeUndefined();
    fetchMock.mockResolvedValueOnce(new Response("bad signature", { status: 401 }));
    await expect(storage.delete("x")).rejects.toThrow("401");
  });
});
