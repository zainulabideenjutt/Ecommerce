import { detectImageType, imageContentType, readImageDimensions } from "../lib/image-bytes";
import { MemoryStorage } from "./do-kv";
import { assertValidKey, type Storage } from "./types";

export type { Storage } from "./types";

export type ImageResizer = (data: Uint8Array, width: number, quality?: number) => Promise<Uint8Array | null>;

let instance: Storage | undefined;
let imageResizer: ImageResizer | undefined;

/** The app-wide storage (injected with R2Storage or DoKvStorage by StoreDO). */
export function getStorage(): Storage {
  instance ??= new MemoryStorage();
  return instance;
}

/** Sets or replaces the app-wide storage driver. */
export function setStorage(storage: Storage | undefined): void {
  instance = storage;
}

/** Optional runtime image resizer (Cloudflare Images binding on Workers). */
export function getImageResizer(): ImageResizer | undefined {
  return imageResizer;
}

export function setImageResizer(resizer: ImageResizer | undefined): void {
  imageResizer = resizer;
}

const CONTENT_TYPES: Record<string, string> = {
  webp: "image/webp",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  avif: "image/avif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
};

const MAX_SERVED_WIDTH = 1280;

/** Builds the HTTP response for GET /uploads/<key>. Sniffs real image bytes before falling back to extension. */
export async function serveUpload(key: string, storage: Storage = getStorage()): Promise<Response> {
  try {
    assertValidKey(key);
    if (key.startsWith("private/")) throw new Error("private"); // e.g. customers' return photos
  } catch {
    return new Response("Not found", { status: 404 });
  }
  let data = await storage.get(key);
  if (!data) return new Response("Not found", { status: 404 });
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  let sniffed = detectImageType(data);
  let type = sniffed ? imageContentType(sniffed) : CONTENT_TYPES[ext];
  const isSvg = ext === "svg" || type === "image/svg+xml";

  // Self-healing resize for legacy oversized -<width>.webp files when Cloudflare IMAGES binding is wired.
  if (!isSvg && sniffed && imageResizer) {
    const match = /-(\d+)\.webp$/.exec(key);
    const requestedWidth = match ? Number(match[1]) : 0;
    if (Number.isInteger(requestedWidth) && requestedWidth > 0) {
      const targetWidth = Math.min(requestedWidth, MAX_SERVED_WIDTH);
      const dims = readImageDimensions(data, sniffed);
      if ((dims.width && dims.width > targetWidth) || sniffed !== "webp") {
        const resized = await imageResizer(data, targetWidth, 78).catch(() => null);
        if (resized && resized.byteLength > 0 && resized.byteLength < data.byteLength) {
          data = resized;
          sniffed = detectImageType(data) ?? "webp";
          type = "image/webp";
          await storage.put(key, data, { contentType: "image/webp" }).catch(() => undefined);
        }
      }
    }
  }

  return new Response(data as BodyInit, {
    headers: {
      "Content-Type": isSvg ? "application/octet-stream" : (type ?? "application/octet-stream"),
      "Content-Length": String(data.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      ...(type && !isSvg ? {} : { "Content-Disposition": "attachment" }),
      ...(isSvg ? { "Content-Security-Policy": "default-src 'none'; sandbox" } : {}),
    },
  });
}
