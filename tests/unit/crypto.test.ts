import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, parseEncryptionKey } from "@/server/lib/crypto";

const key = randomBytes(32);

describe("secret encryption (AES-256-GCM)", () => {
  it("round-trips a secret", () => {
    const secret = "jazzcash-merchant-password-ü-123";
    const encrypted = encryptSecret(secret, key);
    expect(encrypted).toMatch(/^v1\./);
    expect(encrypted).not.toContain(secret);
    expect(decryptSecret(encrypted, key)).toBe(secret);
  });

  it("round-trips an empty string", () => {
    expect(decryptSecret(encryptSecret("", key), key)).toBe("");
  });

  it("uses a fresh IV each time", () => {
    expect(encryptSecret("same", key)).not.toBe(encryptSecret("same", key));
  });

  it("rejects a tampered value", () => {
    const parts = encryptSecret("secret", key).split(".");
    const ct = Buffer.from(parts[3]!, "base64url");
    ct[0] = ct[0]! ^ 0xff;
    parts[3] = ct.toString("base64url");
    expect(() => decryptSecret(parts.join("."), key)).toThrow();
  });

  it("rejects the wrong key", () => {
    const encrypted = encryptSecret("secret", key);
    expect(() => decryptSecret(encrypted, randomBytes(32))).toThrow();
  });

  it("rejects malformed input", () => {
    expect(() => decryptSecret("not-encrypted", key)).toThrow(/Unrecognized/);
  });

  it("validates APP_ENCRYPTION_KEY", () => {
    expect(() => parseEncryptionKey(undefined)).toThrow(/not set/);
    expect(() => parseEncryptionKey(randomBytes(16).toString("base64"))).toThrow(/32 bytes/);
    expect(parseEncryptionKey(key.toString("base64"))).toEqual(key);
  });
});
