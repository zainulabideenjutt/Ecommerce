import { afterEach, expect, it } from "vitest";
import { clientIpFromHeaders, ipBucket, withTrustedIp } from "@/server/lib/client-ip";
import { resetEnvCache } from "@/server/lib/env";

// NFR-7: a visitor can't dodge the sign-in, OTP and checkout limits by inventing an address.

const behind = (header: string | undefined) => {
  if (header) process.env.CLIENT_IP_HEADER = header;
  else delete process.env.CLIENT_IP_HEADER;
  resetEnvCache();
};
afterEach(() => behind(undefined));

it("believes only the address our own proxy added", () => {
  behind(undefined);
  expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "1.1.1.1, 39.40.1.2" }))).toBe("39.40.1.2");
  expect(clientIpFromHeaders(new Headers({ "x-real-ip": "39.40.1.2" }))).toBe("39.40.1.2");
  expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "<script>" }))).toBeNull();
  expect(clientIpFromHeaders(new Headers())).toBeNull();
});

it("uses only Cloudflare's header when that is configured", () => {
  behind("CF-Connecting-IP");
  expect(clientIpFromHeaders(new Headers({ "cf-connecting-ip": "39.40.1.2", "x-forwarded-for": "1.1.1.1" }))).toBe("39.40.1.2");
  expect(clientIpFromHeaders(new Headers({ "x-forwarded-for": "1.1.1.1" }))).toBeNull();
});

it("hands Better Auth a single address and keeps the request body", async () => {
  behind("cf-connecting-ip");
  const request = new Request("http://localhost/api/auth/sign-in/email", {
    method: "POST",
    headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2", "cf-connecting-ip": "39.40.1.2" },
    body: '{"email":"a@b.pk"}',
  });
  const trusted = withTrustedIp(request);
  expect(trusted.headers.get("x-forwarded-for")).toBe("39.40.1.2");
  expect(await trusted.json()).toEqual({ email: "a@b.pk" });
  expect(withTrustedIp(new Request("http://localhost/", { headers: { "x-forwarded-for": "1.1.1.1" } })).headers.has("x-forwarded-for")).toBe(false);
});

it("counts one IPv6 network as one visitor", () => {
  expect(ipBucket("2400:adc5:12:7::1")).toBe("2400:adc5:12:7::/64");
  expect(ipBucket("2400:adc5:0012:0007:aaaa:bbbb:cccc:dddd")).toBe("2400:adc5:12:7::/64");
  expect(ipBucket("2400:adc5::9")).toBe("2400:adc5:0:0::/64");
  expect(ipBucket("::ffff:39.40.1.2")).toBe("39.40.1.2");
  expect(ipBucket("39.40.1.2")).toBe("39.40.1.2");
  expect(ipBucket("unknown")).toBe("unknown");
});
