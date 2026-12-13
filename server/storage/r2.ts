import { assertValidKey, type Storage } from "./types";

export interface R2ObjectLike {
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface R2BucketLike {
  put(key: string, value: Uint8Array | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<R2ObjectLike | null>;
  head(key: string): Promise<unknown | null>;
  delete(key: string): Promise<void>;
}

/**
 * Cloudflare R2-backed storage behind the app's Storage interface.
 * Serves via `publicBaseUrl` (if configured) or `/uploads/<key>`.
 */
export class R2Storage implements Storage {
  constructor(
    private readonly bucket: R2BucketLike,
    private readonly publicBaseUrl?: string,
  ) {}

  async put(key: string, data: Uint8Array, options?: { contentType?: string }): Promise<void> {
    assertValidKey(key);
    await this.bucket.put(
      key,
      data,
      options?.contentType ? { httpMetadata: { contentType: options.contentType } } : undefined,
    );
  }

  async get(key: string): Promise<Uint8Array | null> {
    assertValidKey(key);
    const obj = await this.bucket.get(key);
    if (!obj) return null;
    return new Uint8Array(await obj.arrayBuffer());
  }

  async exists(key: string): Promise<boolean> {
    assertValidKey(key);
    return (await this.bucket.head(key)) !== null;
  }

  async delete(key: string): Promise<void> {
    assertValidKey(key);
    await this.bucket.delete(key);
  }

  url(key: string): string {
    assertValidKey(key);
    if (this.publicBaseUrl) {
      return `${this.publicBaseUrl.replace(/\/$/, "")}/${key}`;
    }
    return `/uploads/${key}`;
  }
}
