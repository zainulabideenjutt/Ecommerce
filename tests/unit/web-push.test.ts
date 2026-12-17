import { describe, expect, it } from "vitest";
import {
  base64UrlDecode,
  base64UrlEncode,
  concatBytes,
  copyBytes,
  createVapidAuthHeader,
  encryptWebPushPayload,
  generateVapidKeyPair,
  utf8Bytes,
} from "@/server/notify/web-push";
import { isSafePushEndpoint } from "@/shared/push";

async function hkdf(
  ikm: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8);
  return copyBytes(new Uint8Array(bits));
}

describe("Web Push VAPID + RFC 8291 encryption", () => {
  it("generates valid P-256 VAPID keys and signs ES256 JWT verified by Web Crypto", async () => {
    const keys = await generateVapidKeyPair();
    expect(keys.publicKey.length).toBe(87);
    expect(keys.publicKey.startsWith("B")).toBe(true);
    expect(keys.privateJwk.kty).toBe("EC");
    expect(keys.privateJwk.crv).toBe("P-256");

    const authHeader = await createVapidAuthHeader(
      "https://fcm.googleapis.com/fcm/send/abc-123",
      "mailto:info@totbay.com",
      keys.publicKey,
      keys.privateJwk,
      1_700_000_000,
    );
    expect(authHeader).toMatch(/^vapid t=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+, k=[A-Za-z0-9_-]+$/);

    const tokenPart = authHeader.split(",")[0]!.slice("vapid t=".length);
    const [h, p, s] = tokenPart.split(".");
    const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(h!))) as { alg: string; typ: string };
    const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(p!))) as { aud: string; exp: number; sub: string };
    expect(header).toEqual({ typ: "JWT", alg: "ES256" });
    expect(claims).toEqual({
      aud: "https://fcm.googleapis.com",
      exp: 1_700_000_000 + 12 * 3600,
      sub: "mailto:info@totbay.com",
    });

    const pubKey = await crypto.subtle.importKey(
      "raw",
      base64UrlDecode(keys.publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const verified = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      pubKey,
      base64UrlDecode(s!),
      utf8Bytes(`${h}.${p}`),
    );
    expect(verified).toBe(true);
  });

  it("encrypts and decrypts a full RFC 8291 aes128gcm payload round-trip", async () => {
    // Simulated browser push subscription ECDH P-256 keypair + 16-byte auth secret.
    const uaPair = (await crypto.subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"],
    )) as CryptoKeyPair;
    const uaPublicBytes = copyBytes(new Uint8Array(await crypto.subtle.exportKey("raw", uaPair.publicKey)));
    const authSecret = new Uint8Array(new ArrayBuffer(16));
    crypto.getRandomValues(authSecret);

    const original = JSON.stringify({
      title: "Order #10234 packed",
      body: "Your order #10234 is packed and ready for dispatch.",
      url: "/orders/10234",
    });
    const encrypted = await encryptWebPushPayload(
      utf8Bytes(original),
      base64UrlEncode(uaPublicBytes),
      base64UrlEncode(authSecret),
    );

    // Parse RFC 8188 header: salt(16) || rs(4) || idlen(1) || asPublic(65)
    expect(encrypted.byteLength).toBeGreaterThan(86);
    const salt = copyBytes(encrypted.slice(0, 16));
    const rs = new DataView(encrypted.buffer, encrypted.byteOffset, encrypted.byteLength).getUint32(16, false);
    const idLen = encrypted[20];
    expect(rs).toBe(4096);
    expect(idLen).toBe(65);
    const asPublicBytes = copyBytes(encrypted.slice(21, 21 + idLen!));
    const ciphertext = copyBytes(encrypted.slice(21 + idLen!));

    const asPubKey = await crypto.subtle.importKey(
      "raw",
      asPublicBytes,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      [],
    );
    const sharedSecret = copyBytes(
      new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asPubKey }, uaPair.privateKey, 256)),
    );
    const ikm = await hkdf(
      sharedSecret,
      authSecret,
      concatBytes(utf8Bytes("WebPush: info\0"), uaPublicBytes, asPublicBytes),
      32,
    );
    const cek = await hkdf(ikm, salt, utf8Bytes("Content-Encoding: aes128gcm\0"), 16);
    const nonce = await hkdf(ikm, salt, utf8Bytes("Content-Encoding: nonce\0"), 12);

    const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["decrypt"]);
    const padded = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, aesKey, ciphertext));
    expect(padded[padded.length - 1]).toBe(0x02);
    const decrypted = new TextDecoder().decode(padded.slice(0, -1));
    expect(decrypted).toBe(original);
  });

  it("validates push endpoints against SSRF targets", () => {
    expect(isSafePushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(isSafePushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/xyz")).toBe(true);
    expect(isSafePushEndpoint("http://fcm.googleapis.com/fcm/send/abc")).toBe(false);
    expect(isSafePushEndpoint("https://localhost/push")).toBe(false);
    expect(isSafePushEndpoint("https://127.0.0.1/push")).toBe(false);
    expect(isSafePushEndpoint("https://10.0.0.5/push")).toBe(false);
    expect(isSafePushEndpoint("https://192.168.1.1/push")).toBe(false);
    expect(isSafePushEndpoint("https://169.254.169.254/latest/meta-data/")).toBe(false);
    expect(isSafePushEndpoint("https://172.16.0.1/push")).toBe(false);
    expect(isSafePushEndpoint("https://[::1]/push")).toBe(false);
  });
});
