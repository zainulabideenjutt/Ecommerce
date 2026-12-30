import { z } from "zod";

// Native Web Push (RFC 8291 + RFC 8292) shared validation & DTOs.
// 100% free browser notifications; no third-party push gateway required.

const IPV4_LITERAL = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** Rejects non-HTTPS, localhost, internal hostnames, IPv6 literals, and private/loopback IPv4 push endpoints (SSRF guard). */
export function isSafePushEndpoint(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  if (!host) return false;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.startsWith("[") ||
    host.includes(":")
  ) {
    return false;
  }
  const m = IPV4_LITERAL.exec(host);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 192 && b === 168) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
  }
  return host.includes(".");
}

export const pushSubscriptionPayloadSchema = z.object({
  endpoint: z.url().max(2000).refine(isSafePushEndpoint, "Invalid push endpoint."),
  keys: z.object({
    p256dh: z.string().trim().min(40).max(200),
    auth: z.string().trim().min(16).max(64),
  }),
});
export type PushSubscriptionPayload = z.infer<typeof pushSubscriptionPayloadSchema>;

export const pushSubscribeRequestSchema = z.object({
  subscription: pushSubscriptionPayloadSchema,
  orderNumber: z.string().trim().min(1).max(20).optional(),
  orderToken: z.string().trim().min(1).max(128).optional(),
});
export type PushSubscribeRequest = z.infer<typeof pushSubscribeRequestSchema>;

export const pushUnsubscribeRequestSchema = z.object({
  endpoint: z.url().max(2000),
});

export const pushSwitchSchema = z.object({
  enabled: z.boolean(),
});

export const pushTestRequestSchema = z.object({
  endpoint: z.url().max(2000).refine(isSafePushEndpoint, "Invalid push endpoint.").optional(),
});

export interface PublicPushConfig {
  enabled: boolean;
  vapidPublicKey: string | null;
}

export interface AdminPushDTO {
  enabled: boolean;
  configured: boolean;
  subscriberCount: number;
  vapidPublicKey: string | null;
}
