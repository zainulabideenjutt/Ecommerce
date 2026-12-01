import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "./env";

/**
 * AES-256-GCM encryption for secrets kept in the database
 * (payment gateway keys FR-A6.4, Leopards credentials FR-A6.6).
 * Format: "v1.<iv>.<authTag>.<ciphertext>", each part base64url.
 */

const VERSION = "v1";
const IV_BYTES = 12;

/** Parses APP_ENCRYPTION_KEY (base64, 32 bytes). Generate one with: openssl rand -base64 32 */
export function parseEncryptionKey(value: string | undefined): Buffer {
  if (!value) {
    throw new Error("APP_ENCRYPTION_KEY is not set. Generate one with: openssl rand -base64 32");
  }
  const key = Buffer.from(value, "base64");
  if (key.length !== 32) {
    throw new Error("APP_ENCRYPTION_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32)");
  }
  return key;
}

function defaultKey(): Buffer {
  return parseEncryptionKey(env().encryptionKey);
}

export function encryptSecret(plaintext: string, key: Buffer = defaultKey()): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, ciphertext].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

/** Throws if the value was tampered with or encrypted with a different key. */
export function decryptSecret(payload: string, key: Buffer = defaultKey()): string {
  const [version, iv, tag, ciphertext] = payload.split(".");
  if (version !== VERSION || !iv || !tag || ciphertext === undefined) {
    throw new Error("Unrecognized encrypted value");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
