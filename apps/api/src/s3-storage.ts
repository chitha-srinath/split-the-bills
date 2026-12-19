import { createHash, createHmac } from "node:crypto";
import { MAX_BILL_PHOTO_BYTES } from "@bill-splitter/core";
import type { PhotoStorage } from "./photo-storage.js";

export interface S3Config {
  /** Browsers upload to and load from it too, so it must be reachable from them. */
  endpoint: string;
  bucket: string;
  region: string;
  accessKey: string;
  secretKey: string;
}

const HOUR_MS = 60 * 60 * 1000;
const hmac = (key: string | Buffer, text: string) =>
  createHmac("sha256", key).update(text).digest();
/** 20261219T101500Z */
const amzDate = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");

/** The image type the first bytes prove; storage only knows what the uploader claimed. */
function sniffMime(head: Buffer): string | null {
  if (head.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (head.subarray(1, 4).toString("latin1") === "PNG") return "image/png";
  if (head.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}

export interface S3Storage extends PhotoStorage {
  /** Lets pages on these origins upload from the browser. Replaces the bucket's CORS rules. */
  allowOrigins(origins: string[]): Promise<void>;
}

/** Any S3-compatible server: VaultS3, AWS S3, Cloudflare R2, MinIO. Signs with AWS Signature V4. */
export function createS3Storage(config: S3Config): S3Storage {
  const { bucket, region, accessKey, secretKey } = config;
  const bucketUrl = new URL(`${config.endpoint.replace(/\/+$/, "")}/${bucket}`);

  const scope = (date: string) => `${date.slice(0, 8)}/${region}/s3/aws4_request`;
  const sign = (date: string, text: string) =>
    [date.slice(0, 8), region, "s3", "aws4_request", text]
      .reduce<string | Buffer>(hmac, `AWS4${secretKey}`)
      .toString("hex");

  function presign(
    method: "GET" | "PUT" | "DELETE",
    path: string,
    extra: Record<string, string> = {},
  ): string {
    // Rounded to the hour so a photo keeps one URL, which browsers can cache; valid for 2-3 hours.
    const date = amzDate(Math.floor(Date.now() / HOUR_MS) * HOUR_MS);
    const url = new URL(bucketUrl.href + path);
    const query = Object.entries({
      "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
      "X-Amz-Credential": `${accessKey}/${scope(date)}`,
      "X-Amz-Date": date,
      "X-Amz-Expires": "10800",
      "X-Amz-SignedHeaders": "host",
      ...extra,
    })
      .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
      .join("&");
    const request = [
      method,
      url.pathname,
      query,
      `host:${url.host}`,
      "",
      "host",
      "UNSIGNED-PAYLOAD",
    ];
    const digest = createHash("sha256").update(request.join("\n")).digest("hex");
    const signature = sign(date, ["AWS4-HMAC-SHA256", date, scope(date), digest].join("\n"));
    return `${url.href}?${query}&X-Amz-Signature=${signature}`;
  }

  const send = (method: "GET" | "PUT" | "DELETE", key: string, init?: RequestInit) =>
    fetch(presign(method, `/${key}`), { ...init, method, signal: AbortSignal.timeout(30_000) });
  const fail = async (response: Response) =>
    new Error(`Photo storage ${response.status}: ${await response.text()}`);

  const storage: S3Storage = {
    signUpload(key) {
      const now = Date.now();
      const date = amzDate(now);
      const fields = {
        key,
        // The web app re-encodes every photo as JPEG before uploading it.
        "Content-Type": "image/jpeg",
        "x-amz-algorithm": "AWS4-HMAC-SHA256",
        "x-amz-credential": `${accessKey}/${scope(date)}`,
        "x-amz-date": date,
      };
      const policy = Buffer.from(
        JSON.stringify({
          expiration: new Date(now + HOUR_MS).toISOString(),
          conditions: [
            { bucket },
            ...Object.entries(fields).map(([name, value]) => ({ [name]: value })),
            ["content-length-range", 1, MAX_BILL_PHOTO_BYTES],
          ],
        }),
      ).toString("base64");
      return {
        url: bucketUrl.href,
        fields: { ...fields, policy, "x-amz-signature": sign(date, policy) },
      };
    },
    async find(key) {
      const response = await send("GET", key, { headers: { Range: "bytes=0-11" } });
      if (response.status === 404) return null;
      if (!response.ok) throw await fail(response);
      const mime = sniffMime(Buffer.from(await response.arrayBuffer()));
      if (!mime) return null;
      return {
        mime,
        bytes: Number(response.headers.get("content-range")?.split("/")[1]),
        version: response.headers.get("etag")!.replaceAll('"', ""),
      };
    },
    async put(key, { mime, data }) {
      const response = await send("PUT", key, {
        headers: { "Content-Type": mime },
        body: new Uint8Array(data),
      });
      if (!response.ok) throw await fail(response);
      const file = await storage.find(key);
      if (!file) throw new Error(`Photo storage kept no image for ${key}`);
      return file;
    },
    // S3 ignores `v`; it makes a replaced photo a new URL.
    url: (key, version) => presign("GET", `/${key}`, { v: version }),
    async delete(key) {
      const response = await send("DELETE", key);
      if (!response.ok && response.status !== 404) throw await fail(response);
    },
    async allowOrigins(origins) {
      const allowed = origins.map((origin) => `<AllowedOrigin>${origin}</AllowedOrigin>`).join("");
      const body = `<CORSConfiguration><CORSRule>${allowed}<AllowedMethod>POST</AllowedMethod><AllowedHeader>*</AllowedHeader></CORSRule></CORSConfiguration>`;
      const response = await fetch(presign("PUT", "", { cors: "" }), {
        method: "PUT",
        // AWS requires the checksum.
        headers: { "Content-MD5": createHash("md5").update(body).digest("base64") },
        body,
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw await fail(response);
    },
  };
  return storage;
}
