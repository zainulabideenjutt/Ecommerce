import { globSync, readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import vinext from "vinext";
import { defineConfig, loadEnv } from "vite";

// "use client" modules: the only app files the browser (and the SSR of client components) loads.
const clientModules = globSync("{app,components,client}/**/*.{ts,tsx}").filter((file) =>
  /^\s*["']use client["']/.test(readFileSync(file, "utf8")),
).map((file) => `./${file}`);

// The Worker only receives variables declared in cloudflare.config.ts, whose values are production's.
// For the local dev server only, read these from .env instead (builds and deploys are unaffected).
const LOCAL_ENV_KEYS = [
  "APP_URL",
  "BETTER_AUTH_URL",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_TRUSTED_ORIGINS",
  "APP_ENCRYPTION_KEY",
  "ADMIN_EMAIL",
  "ADMIN_PASSWORD",
  "ADMIN_NAME",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "RESEND_API_KEY",
  "MAIL_FROM",
  "CLIENT_IP_HEADER",
];

function localEnvBindings(mode: string) {
  const values = loadEnv(mode, process.cwd(), "");
  return Object.fromEntries(
    LOCAL_ENV_KEYS.filter((key) => values[key]).map((key) => [key, { type: "secret" as const }]),
  );
}

export default defineConfig(({ command, mode }) => ({
  define: {
    __ASSET_BUILD_ID__: JSON.stringify(command === "build" ? Date.now().toString(36) : "dev"),
  },
  plugins: [
    vinext({ precompress: false }),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
      config: (loaded) =>
        command === "serve"
          ? { ...loaded, worker: { ...loaded.worker, env: { ...loaded.worker.env, ...localEnvBindings(mode) } } }
          : loaded,
    }),
  ],
  server: { port: 3000, strictPort: true },
  optimizeDeps: { exclude: ["lucide-react"] },
  environments: {
    rsc: {
      dev: {
        warmup: [
          "./app/**/*.{ts,tsx}",
          "./components/**/*.{ts,tsx}",
          "./server/**/*.ts",
          "./shared/**/*.ts",
          "./i18n/**/*.ts",
          "./lib/**/*.ts",
        ],
      },
    },
    ssr: { dev: { warmup: clientModules } },
    client: { dev: { warmup: clientModules } },
  },
}));
