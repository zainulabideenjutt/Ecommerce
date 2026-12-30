import type { DB } from "@/server/db/client";
import { openDatabase, runMigrations } from "@/server/db/local";

/** A fresh in-memory database with all migrations applied. */
export function createTestDb(): DB {
  const db = openDatabase(":memory:");
  runMigrations(db);
  return db as unknown as DB;
}
