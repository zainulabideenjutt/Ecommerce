import "dotenv/config";
import { openDatabase, runMigrations, type DB } from "../server/db/client";
import { env } from "../server/lib/env";

/**
 * Seeders run in order and must be idempotent (safe to run twice).
 * Later phases add: store settings, cities, zones, pages, templates, first admin.
 */
const seeders: Array<{ name: string; run: (db: DB) => void | Promise<void> }> = [];

const db = openDatabase(env().databasePath);
runMigrations(db);
for (const seeder of seeders) {
  await seeder.run(db);
  console.log(`[seed] ${seeder.name}`);
}
console.log(`[seed] done (${seeders.length} seeders)`);
