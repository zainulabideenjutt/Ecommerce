import { assertValidKey, type Storage } from "./types";

const KEY_PREFIX = "upload:";

export interface DoKvBackend {
  get<T = unknown>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean>;
}

/**
 * Durable Object KV-backed file storage fallback when an R2 bucket binding is not yet attached.
 */
export class DoKvStorage implements Storage {
  constructor(
    private readonly storage: DoKvBackend,
    private readonly publicPath = "/uploads",
  ) {}

  private keyFor(key: string): string {
    assertValidKey(key);
    return `${KEY_PREFIX}${key}`;
  }

  async put(key: string, data: Uint8Array): Promise<void> {
    await this.storage.put(this.keyFor(key), data);
  }

  async get(key: string): Promise<Uint8Array | null> {
    const raw = await this.storage.get<Uint8Array | ArrayBuffer>(this.keyFor(key));
    if (!raw) return null;
    return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  }

  async exists(key: string): Promise<boolean> {
    return (await this.storage.get(this.keyFor(key))) !== undefined;
  }

  async delete(key: string): Promise<void> {
    await this.storage.delete(this.keyFor(key));
  }

  url(key: string): string {
    assertValidKey(key);
    return `${this.publicPath}/${key}`;
  }
}

export class MemoryStorage implements Storage {
  private readonly files = new Map<string, Uint8Array>();

  constructor(private readonly publicPath = "/uploads") {}

  async put(key: string, data: Uint8Array): Promise<void> {
    assertValidKey(key);
    this.files.set(key, new Uint8Array(data));
  }

  async get(key: string): Promise<Uint8Array | null> {
    assertValidKey(key);
    return this.files.get(key) ?? null;
  }

  async exists(key: string): Promise<boolean> {
    assertValidKey(key);
    return this.files.has(key);
  }

  async delete(key: string): Promise<void> {
    assertValidKey(key);
    this.files.delete(key);
  }

  url(key: string): string {
    assertValidKey(key);
    return `${this.publicPath}/${key}`;
  }
}
