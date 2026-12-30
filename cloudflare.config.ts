import { bindings, defineConfig, defineWorker, exports } from "cf/config";

export default defineConfig({
  accountId: "a356b3bd7393f743ee9ea5fb3e65a5a7",
  worker: defineWorker({
    name: "zainwear",
    entrypoint: "./worker/index.ts",
    compatibilityDate: "2026-12-01",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: true,
    domains: ["totbay.com", "www.totbay.com"],
    observability: {
      enabled: true,
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      STORE: bindings.durableObject({
        worker: "zainwear",
        exportName: "StoreDO",
      }),
      IMAGES: bindings.images(),
      // Uncomment after enabling R2 in Cloudflare Dashboard and creating bucket "zainwear-uploads":
      // UPLOADS: bindings.r2({ bucketName: "zainwear-uploads" }),
      APP_URL: bindings.text("https://totbay.com"),
      BETTER_AUTH_URL: bindings.text("https://totbay.com"),
      CLIENT_IP_HEADER: bindings.text("cf-connecting-ip"),
      MAIL_FROM: bindings.text("TotBay <info@totbay.com>"),
    },
    exports: {
      StoreDO: exports.durableObject({
        storage: "sqlite",
      }),
    },
  }),
});
