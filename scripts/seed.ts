import "dotenv/config";
import type { DB } from "../server/db/client";
import { openDatabase, runMigrations } from "../server/db/local";
import { seedFirstAdmin } from "../server/db/seed/admin";
import { seedAttributes } from "../server/db/seed/attributes";
import { seedCities } from "../server/db/seed/cities";
import { seedFaqs } from "../server/db/seed/faqs";
import { seedHomeSections } from "../server/db/seed/home-sections";
import { seedNotificationTemplates } from "../server/db/seed/notification-templates";
import { seedSystemPages } from "../server/db/seed/pages";
import { seedSettings } from "../server/db/seed/settings";
import { env } from "../server/lib/env";

// Seeders run in order and must be idempotent (safe to run twice).
const seeders: Array<{ name: string; run: (db: DB) => unknown }> = [
  { name: "settings", run: seedSettings },
  { name: "cities", run: seedCities },
  { name: "attributes", run: seedAttributes },
  { name: "home sections", run: seedHomeSections },
  { name: "system pages", run: seedSystemPages },
  { name: "faqs", run: seedFaqs },
  { name: "notification templates", run: seedNotificationTemplates },
  { name: "first admin", run: seedFirstAdmin },
];

const db = openDatabase(env().databasePath) as unknown as DB;
runMigrations(db);
for (const seeder of seeders) {
  const note = await seeder.run(db);
  console.log(`[seed] ${seeder.name}${typeof note === "string" ? `: ${note}` : ""}`);
}
console.log(`[seed] done (${seeders.length} seeders)`);
