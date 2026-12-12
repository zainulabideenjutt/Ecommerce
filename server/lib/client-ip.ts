import { isIP } from "node:net";
import { env } from "./env";

// Which address a request really came from (NFR-7: rate limits, NFR-6: sign-in records).
// Anyone can send X-Forwarded-For or CF-Connecting-IP themselves, so only a value written by our own
// proxy counts:
// - CLIENT_IP_HEADER set (e.g. "cf-connecting-ip" behind Cloudflare): that header alone.
// - otherwise the last X-Forwarded-For entry: proxies append, so earlier ones are the visitor's claim.

export function clientIpFromHeaders(headers: Headers): string | null {
  const name = env().clientIpHeader;
  const raw = name ? headers.get(name) : (headers.get("x-forwarded-for")?.split(",").pop() ?? headers.get("x-real-ip"));
  const ip = raw?.trim() ?? "";
  return isIP(ip) ? ip : null;
}

/** Rate-limit key: one IPv6 customer owns a whole /64 network, so the last 64 bits are ignored. */
export function ipBucket(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (mapped) return mapped[1]!;
  const [head = "", tail] = ip.toLowerCase().split("%")[0]!.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

/**
 * The same request with X-Forwarded-For reduced to that one address. Better Auth only accepts a
 * single value there; given a list it puts every visitor in one shared rate-limit bucket.
 */
export function withTrustedIp(request: Request): Request {
  const ip = clientIpFromHeaders(request.headers);
  if (request.headers.get("x-forwarded-for") === ip) return request;
  const headers = new Headers(request.headers);
  if (ip) headers.set("x-forwarded-for", ip);
  else headers.delete("x-forwarded-for");
  return new Request(request, { headers });
}
