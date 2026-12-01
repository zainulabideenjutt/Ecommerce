import { afterEach, beforeEach } from "vitest";
import { setDb } from "@/server/db/client";
import { createTestDb } from "./db";

// Every API test gets its own fresh in-memory database.
beforeEach(() => {
  setDb(createTestDb());
});

afterEach(() => {
  setDb(undefined);
});
