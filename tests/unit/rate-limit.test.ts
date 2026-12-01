import { describe, expect, it } from "vitest";
import { consumeRateLimit } from "@/server/lib/rate-limit";
import { createTestDb } from "../setup/db";

describe("consumeRateLimit", () => {
  it("allows up to the limit, then blocks until the window resets", () => {
    const db = createTestDb();
    const t0 = 1_000_000;
    const hit = (now: number) => consumeRateLimit(db, "login:1.2.3.4", 3, 60_000, now);

    expect(hit(t0)).toEqual({ allowed: true, remaining: 2, resetAt: t0 + 60_000 });
    expect(hit(t0 + 1)).toMatchObject({ allowed: true, remaining: 1 });
    expect(hit(t0 + 2)).toMatchObject({ allowed: true, remaining: 0 });
    expect(hit(t0 + 3)).toEqual({ allowed: false, remaining: 0, resetAt: t0 + 60_000 });
    expect(hit(t0 + 59_999).allowed).toBe(false);
    expect(hit(t0 + 60_000)).toEqual({ allowed: true, remaining: 2, resetAt: t0 + 120_000 });
  });

  it("keeps keys independent", () => {
    const db = createTestDb();
    consumeRateLimit(db, "otp:a", 1, 60_000, 0);
    expect(consumeRateLimit(db, "otp:a", 1, 60_000, 1).allowed).toBe(false);
    expect(consumeRateLimit(db, "otp:b", 1, 60_000, 1).allowed).toBe(true);
  });
});
