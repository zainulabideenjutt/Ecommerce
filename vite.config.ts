import { globSync, readFileSync } from "node:fs";
import vinext from "vinext";
import { defineConfig } from "vite";

// "use client" modules: the only app files the browser (and the SSR of client components) loads.
// Server-only files stay out of those environments, so warming never pulls server packages
// (better-sqlite3, sharp …) into the browser's dependency scan.
const clientModules = globSync("{app,components,client}/**/*.{ts,tsx}").filter((file) =>
  /^\s*["']use client["']/.test(readFileSync(file, "utf8")),
).map((file) => `./${file}`);

export default defineConfig({
  // Scripts and styles are compressed once at build time (.br, .gz), so phones download about a quarter
  // of the bytes (NFR-2).
  plugins: [vinext({ precompress: true })],
  // Same port as `vinext start` and APP_URL.
  server: { port: 3000, strictPort: true },
  // lucide-react's Icon is shared by server and client components; @vitejs/plugin-rsc
  // asks for it to be excluded from pre-bundling. Icons are imported one file each.
  optimizeDeps: { exclude: ["lucide-react"] },
  // Dev only: transform the app's files in the background as soon as `npm run dev` starts, so
  // the first click on each page doesn't wait ~1–2 s for Vite to compile it. Production builds
  // are unaffected (they prefetch each link's loading shell instead).
  // https://vite.dev/guide/performance#warm-up-frequently-used-files
  environments: {
    // Server components and everything they import (server environments don't follow imports
    // on their own, so the server folders are listed too).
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
    // Server-side render of client components, and the browser (which also follows imports).
    ssr: { dev: { warmup: clientModules } },
    client: { dev: { warmup: clientModules } },
  },
});
