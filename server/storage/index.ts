import { env } from "../lib/env";
import { LocalDiskStorage } from "./local-disk";
import { assertValidKey, type Storage } from "./types";

export type { Storage } from "./types";

let instance: Storage | undefined;

/** The app-wide storage. Swap the driver here (e.g. R2) without touching callers. */
export function getStorage(): Storage {
  instance ??= new LocalDiskStorage(env().uploadsDir);
  return instance;
}

/** Test helper: replace or reset the app-wide storage. */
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

/** Builds the HTTP response for GET /uploads/<key>. Unknown types are never served inline. */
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
  const type = CONTENT_TYPES[ext];
  return new Response(data as BodyInit, {
    headers: {
      "Content-Type": type ?? "application/octet-stream",
      "Content-Length": String(data.byteLength),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      ...(type ? {} : { "Content-Disposition": "attachment" }),
      ...(ext === "svg" ? { "Content-Security-Policy": "script-src 'none'" } : {}),
    },
  });
}
