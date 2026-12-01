import { Hono } from "hono";
import { testClient } from "hono/testing";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { app } from "@/server/app";
import { setDb } from "@/server/db/client";
import { AppError, handleError, handleNotFound } from "@/server/lib/errors";
import { rateLimit } from "@/server/lib/rate-limit";
import { validate } from "@/server/lib/validate";
import { pkMobileSchema } from "@/shared/phone";

describe("GET /api/health", () => {
  it("reports ok with a working database (typed RPC client)", async () => {
    const res = await testClient(app).api.health.$get();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ status: "ok", db: "ok" });
    expect(new Date(body.time).toString()).not.toBe("Invalid Date");
  });

  it("reports 503 when the database is unavailable", async () => {
    setDb({ get: () => { throw new Error("disk I/O error"); } } as never);
    const res = await app.request("/api/health");
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: "error", db: "error" });
  });

  it("sends security headers", async () => {
    const res = await app.request("/api/health");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("x-frame-options")).toBe("SAMEORIGIN");
  });
});

describe("error shape", () => {
  it("unknown API routes return 404 in the standard shape", async () => {
    const res = await app.request("/api/does-not-exist");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: "NOT_FOUND", message: "We couldn't find what you were looking for." },
    });
  });

  it("blocks cross-site form posts (CSRF)", async () => {
    const res = await app.request("/api/health", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", origin: "https://evil.example" },
      body: "a=1",
    });
    expect(res.status).toBe(403);
  });

  // A throwaway app using the same building blocks as real routes.
  const demo = new Hono()
    .post("/phone", validate("json", z.object({ phone: pkMobileSchema })), (c) =>
      c.json({ phone: c.req.valid("json").phone }),
    )
    .get("/boom", () => {
      throw new AppError(409, "OUT_OF_STOCK", "Only 2 left");
    })
    .get("/crash", () => {
      throw new Error("db exploded with secrets");
    })
    .get("/limited", rateLimit({ name: "demo", limit: 2, windowMs: 60_000 }), (c) => c.text("ok"));
  demo.onError(handleError);
  demo.notFound(handleNotFound);

  const post = (body: unknown) =>
    demo.request("/phone", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("validation errors return 422 with field messages", async () => {
    const res = await post({ phone: "12345" });
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({
      error: {
        code: "VALIDATION_ERROR",
        message: "Please check the highlighted fields.",
        fields: { phone: ["Enter a valid Pakistani mobile number, e.g. +92 300 1234567"] },
      },
    });
  });

  it("valid input passes through normalized", async () => {
    const res = await post({ phone: "0300 1234567" });
    expect(await res.json()).toEqual({ phone: "+923001234567" });
  });

  it("AppError keeps its status and code", async () => {
    const res = await demo.request("/boom");
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: { code: "OUT_OF_STOCK", message: "Only 2 left" } });
  });

  it("unexpected errors return 500 without leaking details", async () => {
    const res = await demo.request("/crash");
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("secrets");
    expect(JSON.parse(text).error.code).toBe("INTERNAL_ERROR");
  });

  it("rate limit returns 429 with Retry-After", async () => {
    const hit = () => demo.request("/limited", { headers: { "x-forwarded-for": "5.6.7.8" } });
    expect((await hit()).status).toBe(200);
    expect((await hit()).status).toBe(200);
    const res = await hit();
    expect(res.status).toBe(429);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await res.json()).error.code).toBe("RATE_LIMITED");
    const other = await demo.request("/limited", { headers: { "x-forwarded-for": "9.9.9.9" } });
    expect(other.status).toBe(200);
  });
});
