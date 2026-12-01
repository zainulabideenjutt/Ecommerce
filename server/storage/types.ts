/**
 * File storage interface. Local disk now; Cloudflare R2 later behind the same interface.
 * Keys are relative paths like "products/12/abc-640.webp".
 */
export interface Storage {
  put(key: string, data: Uint8Array, options?: { contentType?: string }): Promise<void>;
  /** Returns null when the file does not exist. */
  get(key: string): Promise<Uint8Array | null>;
  exists(key: string): Promise<boolean>;
  /** Deleting a missing file is not an error. */
  delete(key: string): Promise<void>;
  /** Public URL path for the file, e.g. "/uploads/products/12/abc-640.webp". */
  url(key: string): string;
}

/** Keys: letters, digits, "-", "_", "." and "/" separators; no empty, "." or ".." segments. */
export function assertValidKey(key: string): void {
  const valid =
    /^[A-Za-z0-9][A-Za-z0-9._\-/]*$/.test(key) &&
    key.length <= 512 &&
    key.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
  if (!valid) throw new Error(`Invalid storage key: ${JSON.stringify(key)}`);
}
