import { openDatabase, runMigrations, type DB } from "@/server/db/client";

/** A fresh in-memory database with all migrations applied. */
export function createTestDb(): DB {
  const db = openDatabase(":memory:");
  runMigrations(db);
  return db;
}
