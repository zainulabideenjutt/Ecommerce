import "dotenv/config";
import { openDatabase, runMigrations, type DB } from "../server/db/client";
import { seedCities } from "../server/db/seed/cities";
import { seedSettings } from "../server/db/seed/settings";
import { env } from "../server/lib/env";

// Seeders run in order and must be idempotent (safe to run twice).
const seeders: Array<{ name: string; run: (db: DB) => void | Promise<void> }> = [
  { name: "settings", run: seedSettings },
  { name: "cities", run: seedCities },
];

const db = openDatabase(env().databasePath);
runMigrations(db);
for (const seeder of seeders) {
  await seeder.run(db);
  console.log(`[seed] ${seeder.name}`);
}
console.log(`[seed] done (${seeders.length} seeders)`);
