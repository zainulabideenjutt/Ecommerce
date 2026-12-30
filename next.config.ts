import type { NextConfig } from "next";

// NFR-7: what a page may load, send to, and be framed by. Built into `npm run build`, so APP_URL has to
// be right at build time. Scripts need 'unsafe-inline' because the framework streams page data in inline
// scripts; admin and customer text never becomes script (rich text is sanitized on save, the rest is
// escaped). API and /uploads responses set their own headers (server/app.ts, server/storage).
const isHttps = (process.env.APP_URL ?? "").startsWith("https://");
const csp = [
  "default-src 'self'",
  // Allows Cloudflare Web Analytics beacon.min.js alongside GA4 and Meta Pixel.
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://connect.facebook.net https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.google-analytics.com https://*.googletagmanager.com https://www.facebook.com",
  "font-src 'self' data:",
  // cloudflareinsights.com receives Web Analytics RUM beacons; *.a.run.app and *.on.aws are Meta Pixel's
  // rotating Cloud Run / AWS ECS /events?cee=no collectors (restricted to connect-src, never script-src).
  "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://www.facebook.com https://connect.facebook.net https://cloudflareinsights.com https://*.a.run.app https://*.on.aws",
  // The pay page posts the customer to JazzCash or Easypaisa (server/payments).
  "form-action 'self' https://sandbox.jazzcash.com.pk https://payments.jazzcash.com.pk https://easypaystg.easypaisa.com.pk https://easypay.easypaisa.com.pk https://www.facebook.com",
  "frame-src 'self'",
  "worker-src 'self'",
  "frame-ancestors 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  ...(isHttps ? ["upgrade-insecure-requests"] : []),
].join("; ");
const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  // NFR-6: after the first visit browsers refuse plain http for a year.
  ...(isHttps ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  // The dev server needs inline eval and web sockets, so the headers are for the production build only.
  headers: async () =>
    process.env.NODE_ENV === "production" ? [{ source: "/((?!api/|uploads/).*)", headers: securityHeaders }] : [],
  // Title, description and share tags go in <head> for every visitor, not only the crawlers on the
  // built-in list (NFR-10). They come from SQLite, so nothing waits for them.
  htmlLimitedBots: /.*/,
  // Native Node packages are excluded so Vite bundles cleanly for Cloudflare Workers.
  // Dev server only: the payment sandboxes post the customer back to /api/payments/*/return from their
  // own domains (Phase 14). Production has no such check; the gateway classes verify every post.
  allowedDevOrigins: ["sandbox.jazzcash.com.pk", "easypaystg.easypaisa.com.pk"],
};

export default nextConfig;
