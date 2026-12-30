import { detectImageType, imageContentType } from "../lib/image-bytes";
import { MemoryStorage } from "./do-kv";
import { assertValidKey, type Storage } from "./types";

export type { Storage } from "./types";

let instance: Storage | undefined;

/** The app-wide storage (injected with R2Storage or DoKvStorage by StoreDO). */
export function getStorage(): Storage {
  instance ??= new MemoryStorage();
  return instance;
}

/** Sets or replaces the app-wide storage driver. */
export function setStorage(storage: Storage | undefined): void {
  instance = storage;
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

/** Builds the HTTP response for GET /uploads/<key>. Sniffs real image bytes before falling back to extension. */
export async function serveUpload(key: string, storage: Storage = getStorage()): Promise<Response> {
  try {
    assertValidKey(key);
    if (key.startsWith("private/")) throw new Error("private"); // e.g. customers' return photos
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const data = await storage.get(key);
  if (!data) return new Response("Not found", { status: 404 });
  const ext = key.split(".").pop()?.toLowerCase() ?? "";
  const sniffed = detectImageType(data);
  const type = sniffed ? imageContentType(sniffed) : CONTENT_TYPES[ext];
  const isSvg = ext === "svg" || type === "image/svg+xml";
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
