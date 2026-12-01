import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe(".env.example", () => {
  const text = readFileSync(new URL("../../.env.example", import.meta.url), "utf8");

  // Regression (Phase 0): NODE_ENV=development in .env made `vite build` emit dev JSX,
  // and every production page failed with "jsxDEV is not a function".
  it("does not set NODE_ENV", () => {
    expect(text).not.toMatch(/^\s*NODE_ENV\s*=/m);
  });

  it("documents the required variables", () => {
    for (const name of ["APP_URL", "DATA_DIR", "APP_ENCRYPTION_KEY"]) {
      expect(text).toMatch(new RegExp(`^${name}=`, "m"));
    }
  });
});
