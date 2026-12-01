import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Separate config so tests don't load the vinext plugin (vitest.dev/guide/projects).
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./", import.meta.url)) },
  },
  test: {
    environment: "node",
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["tests/unit/**/*.test.ts"] },
      },
      {
        extends: true,
        test: {
          name: "api",
          include: ["tests/api/**/*.test.ts"],
          setupFiles: ["tests/setup/api.ts"],
        },
      },
    ],
  },
});
