import { globSync, readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import vinext from "vinext";
import { defineConfig } from "vite";

// "use client" modules: the only app files the browser (and the SSR of client components) loads.
const clientModules = globSync("{app,components,client}/**/*.{ts,tsx}").filter((file) =>
  /^\s*["']use client["']/.test(readFileSync(file, "utf8")),
).map((file) => `./${file}`);

export default defineConfig({
  plugins: [
    vinext({ precompress: false }),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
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
});
