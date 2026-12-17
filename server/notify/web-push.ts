import { PermanentJobError } from "../queue/types";

// Pure Web Crypto implementation of RFC 8291 (Message Encryption for Web Push, aes128gcm)
// and RFC 8292 (VAPID ECDSA P-256 ES256 authentication). Runs natively in Cloudflare Workers and Node >= 22.

const encoder = new TextEncoder();

export interface VapidKeyPair {
  publicKey: string;
  privateJwk: JsonWebKey;
}

export interface WebPushSubscriptionTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushMessage {
  title: string;
  body: string;
  url: string;
  tag?: string;
  icon?: string;
  badge?: string;
}

export function utf8Bytes(text: string): Uint8Array<ArrayBuffer> {
  const encoded = encoder.encode(text);
  const out = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  out.set(encoded);
  return out;
}

export function copyBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  out.set(bytes);
  return out;
}

export function concatBytes(...parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const total = parts.reduce((sum, p) => sum + p.byteLength, 0);
  const out = new Uint8Array(new ArrayBuffer(total));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(value: string): Uint8Array<ArrayBuffer> {
  const clean = value.trim().replace(/-/g, "+").replace(/_/g, "/");
  if (!clean || !/^[A-Za-z0-9+/]*=*$/.test(clean)) {
    throw new Error("Invalid base64url input");
  }
  const pad = clean.length % 4 === 0 ? "" : "=".repeat(4 - (clean.length % 4));
  const bin = atob(clean + pad);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

/** Validates decoded p256dh (65-byte uncompressed P-256 point) and auth (16-byte secret). */
export function parseSubscriptionKeys(p256dhB64: string, authB64: string): {
  uaPublic: Uint8Array<ArrayBuffer>;
  authSecret: Uint8Array<ArrayBuffer>;
} {
  const uaPublic = base64UrlDecode(p256dhB64);
  const authSecret = base64UrlDecode(authB64);
  if (uaPublic.byteLength !== 65 || uaPublic[0] !== 0x04) {
    throw new Error("Invalid p256dh public key");
  }
  if (authSecret.byteLength !== 16) {
    throw new Error("Invalid auth secret");
  }
  return { uaPublic, authSecret };
}

/** Generates an ECDSA P-256 VAPID keypair (uncompressed 65-byte public key + private JWK). */
export async function generateVapidKeyPair(): Promise<VapidKeyPair> {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const rawPub = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const privateJwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  return { publicKey: base64UrlEncode(rawPub), privateJwk };
}

/** Builds a signed RFC 8292 `Authorization: vapid t=..., k=...` header value. */
export async function createVapidAuthHeader(
  endpoint: string,
  subject: string,
  publicKeyB64: string,
  privateJwk: JsonWebKey,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<string> {
  const audience = new URL(endpoint).origin;
  const headerB64 = base64UrlEncode(utf8Bytes(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payloadB64 = base64UrlEncode(
    utf8Bytes(JSON.stringify({ aud: audience, exp: nowSec + 12 * 3600, sub: subject })),
  );
  const signingInput = utf8Bytes(`${headerB64}.${payloadB64}`);
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    privateJwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  // Web Crypto ECDSA P-256 signatures use 64-byte IEEE P1363 (r || s), matching RFC 7515 ES256.
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, privateKey, signingInput),
  );
  return `vapid t=${headerB64}.${payloadB64}.${base64UrlEncode(signature)}, k=${publicKeyB64}`;
}

async function hkdfDerive(
  ikm: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  byteLength: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    byteLength * 8,
  );
  return copyBytes(new Uint8Array(bits));
}

function randomBytes16(): Uint8Array<ArrayBuffer> {
  const buf = new Uint8Array(new ArrayBuffer(16));
  crypto.getRandomValues(buf);
  return buf;
}

/**
 * Encrypts a push payload according to RFC 8291 + RFC 8188 (`aes128gcm`),
 * returning the 86-byte content-coding header followed by the AES-128-GCM ciphertext.
 */
export async function encryptWebPushPayload(
  plaintext: Uint8Array,
  p256dhB64: string,
  authB64: string,
  opts?: { salt?: Uint8Array<ArrayBuffer>; ephemeralKeyPair?: CryptoKeyPair },
): Promise<Uint8Array<ArrayBuffer>> {
  const { uaPublic, authSecret } = parseSubscriptionKeys(p256dhB64, authB64);
  const uaKey = await crypto.subtle.importKey(
    "raw",
    uaPublic,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );
  const ephemeral =
    opts?.ephemeralKeyPair ??
    ((await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair);
  const asPublic = copyBytes(new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey)));

  const ecdhSecret = copyBytes(
    new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, ephemeral.privateKey, 256)),
  );
  const keyInfo = concatBytes(utf8Bytes("WebPush: info\0"), uaPublic, asPublic);
  const ikm = await hkdfDerive(ecdhSecret, authSecret, keyInfo, 32);

  const salt = opts?.salt ? copyBytes(opts.salt) : randomBytes16();
  const cek = await hkdfDerive(ikm, salt, utf8Bytes("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfDerive(ikm, salt, utf8Bytes("Content-Encoding: nonce\0"), 12);

  const padded = concatBytes(plaintext, new Uint8Array([0x02]));
  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, padded),
  );

  // RFC 8188 header: salt (16) || rs uint32be (4) || idlen (1) || keyid (65)
  const header = new Uint8Array(new ArrayBuffer(16 + 4 + 1 + asPublic.byteLength));
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096, false);
  header[20] = asPublic.byteLength;
  header.set(asPublic, 21);

  return concatBytes(header, ciphertext);
}

/** Sends an encrypted RFC 8291 push notification to a browser's push endpoint. */
export async function sendWebPush(
  sub: WebPushSubscriptionTarget,
  msg: WebPushMessage,
  vapid: VapidKeyPair & { subject: string },
): Promise<{ ok: true } | { gone: true }> {
  const payload = utf8Bytes(
    JSON.stringify({
      title: msg.title,
      body: msg.body,
      url: msg.url,
      tag: msg.tag ?? "totbay-order",
      icon: msg.icon ?? "/api/push/icon.png",
      badge: msg.badge ?? "/api/push/icon.png",
    }),
  );
  const body = await encryptWebPushPayload(payload, sub.p256dh, sub.auth);
  const authorization = await createVapidAuthHeader(
    sub.endpoint,
    vapid.subject,
    vapid.publicKey,
    vapid.privateJwk,
  );

  const res = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "86400",
      Urgency: "high",
    },
    body,
  });

  if (res.status === 200 || res.status === 201 || res.status === 202) {
    return { ok: true };
  }
  if (res.status === 404 || res.status === 410) {
    return { gone: true };
  }
  const detail = await res.text().catch(() => "");
  if (res.status === 429 || res.status >= 500) {
    throw new Error(`Push gateway temporary failure (${res.status}): ${detail.slice(0, 120)}`);
  }
  throw new PermanentJobError(`Push rejected (${res.status}): ${detail.slice(0, 120)}`);
}
