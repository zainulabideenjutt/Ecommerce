import { afterEach, beforeEach } from "vitest";
import { setDb } from "@/server/db/client";
import { createTestDb } from "./db";

process.env.BETTER_AUTH_SECRET ??= "test-secret-test-secret-test-secret-0123";

// Every API test gets its own fresh in-memory database.
beforeEach(() => {
  setDb(createTestDb());
});

afterEach(() => {
  setDb(undefined);
  delete process.env.AUTH_RATE_LIMIT;
});
