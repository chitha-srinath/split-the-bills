import { createHash } from "node:crypto";
import type { PhotoUpload } from "@bill-splitter/core";

export interface StoredPhoto {
  mime: string;
  data: Buffer;
}

/** What the database keeps about a photo in storage. */
export interface PhotoFile {
  mime: string;
  bytes: number;
  /** Only from providers that report it. */
  width?: number;
  height?: number;
  /** Changes when the file under the same key is replaced. */
  version: string;
}

/**
 * Where photo bytes live. The database keeps only metadata, so changing provider means
 * implementing these methods and copying the files across under the same keys.
 */
export interface PhotoStorage {
  /**
   * Lets a browser upload a JPEG under this key, for up to an hour. Without `replace`, a provider
   * that can't cap the size itself must refuse to overwrite, or a checked file could be swapped.
   */
  signUpload(key: string, replace?: boolean): PhotoUpload;
  /** The uploaded file as storage sees it, so a browser's word is never trusted; null if absent. */
  find(key: string): Promise<PhotoFile | null>;
  /** Uploads from the server. */
  put(key: string, photo: StoredPhoto): Promise<PhotoFile>;
  /** A signed link the browser loads the photo from. Check access before giving it out. */
  url(key: string, version: string): string;
  /** Succeeds when the photo is already gone, so a failed delete can be retried. */
  delete(key: string): Promise<void>;
}

/** Splits a data URL already checked against core's IMAGE_DATA_URL. */
export function parseImageDataUrl(dataUrl: string): StoredPhoto {
  const [, mime, base64] = /^data:(image\/[a-z]+);base64,(.*)$/.exec(dataUrl)!;
  return { mime: mime!, data: Buffer.from(base64!, "base64") };
}

const sha1 = (text: string) => createHash("sha1").update(text).digest();

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export function createCloudinaryStorage(config: CloudinaryConfig): PhotoStorage {
  const { cloudName, apiKey, apiSecret } = config;

  function sign(
    action: "upload" | "explicit" | "destroy",
    params: Record<string, string>,
  ): PhotoUpload {
    const signed: Record<string, string> = {
      ...params,
      timestamp: String(Math.floor(Date.now() / 1000)),
      // "authenticated" files open only through a signed URL.
      type: "authenticated",
    };
    const toSign = Object.keys(signed)
      .sort()
      .map((name) => `${name}=${signed[name]}`)
      .join("&");
    const signature = sha1(toSign + apiSecret).toString("hex");
    return {
      url: `https://api.cloudinary.com/v1_1/${cloudName}/image/${action}`,
      fields: { ...signed, api_key: apiKey, signature },
    };
  }

  function send({ url, fields }: PhotoUpload, file?: Blob) {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    if (file) form.set("file", file);
    return fetch(url, { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
  }

  async function read<T>(response: Response): Promise<T> {
    if (!response.ok) throw new Error(`Cloudinary ${response.status}: ${await response.text()}`);
    return (await response.json()) as T;
  }

  async function readFile(response: Response): Promise<PhotoFile> {
    const file = await read<{
      format: string;
      bytes: number;
      width: number;
      height: number;
      version: number;
    }>(response);
    return {
      mime: `image/${file.format === "jpg" ? "jpeg" : file.format}`,
      bytes: file.bytes,
      width: file.width,
      height: file.height,
      version: String(file.version),
    };
  }

  const signUpload = (key: string, replace = false) =>
    sign("upload", {
      public_id: key,
      allowed_formats: "jpg,png,webp",
      overwrite: String(replace),
    });

  return {
    signUpload,
    async find(key) {
      const response = await send(sign("explicit", { public_id: key }));
      return response.status === 404 ? null : readFile(response);
    },
    async put(key, { mime, data }) {
      return readFile(
        await send(signUpload(key, true), new Blob([new Uint8Array(data)], { type: mime })),
      );
    },
    // shortcut: these links don't expire; use Cloudinary's expiring download URLs if a leaked link must die.
    url(key, version) {
      const signature = sha1(key + apiSecret)
        .toString("base64url")
        .slice(0, 8);
      return `https://res.cloudinary.com/${cloudName}/image/authenticated/s--${signature}--/v${version}/${key}`;
    },
    async delete(key) {
      const { result } = await read<{ result?: string }>(
        await send(sign("destroy", { public_id: key, invalidate: "true" })),
      );
      if (result !== "ok" && result !== "not found")
        throw new Error(`Cloudinary destroy: ${result}`);
    },
  };
}
