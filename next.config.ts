import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native module: load from node_modules at runtime instead of bundling.
  serverExternalPackages: ["better-sqlite3", "@node-rs/argon2", "sharp"],
  // Dev server only: the payment sandboxes post the customer back to /api/payments/*/return from their
  // own domains (Phase 14). Production has no such check; the gateway classes verify every post.
  allowedDevOrigins: ["sandbox.jazzcash.com.pk", "easypaystg.easypaisa.com.pk"],
};

export default nextConfig;
