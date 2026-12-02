import { afterEach, beforeEach } from "vitest";
import { setDb } from "@/server/db/client";
import { setQueue } from "@/server/queue";
import { createTestDb } from "./db";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-0123";
// Vitest doesn't load .env; order tokens and secret settings need a key.
process.env.APP_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString("base64");

// Every API test gets its own fresh in-memory database.
beforeEach(() => {
  setDb(createTestDb());
  setQueue(undefined);
});

afterEach(() => {
  setDb(undefined);
  setQueue(undefined);
  delete process.env.AUTH_RATE_LIMIT;
});
