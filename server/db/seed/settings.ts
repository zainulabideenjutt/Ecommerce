import type { DB } from "../client";
import { settings } from "../schema";
import { settingDefinitions, settingKeys } from "@/shared/settings";

// Writes each default once. Values the admin has changed are never overwritten.
// "delivery.charge_enabled" starts false: delivery is free at launch (FR-S.0).
// Chunked to <= 10 rows per INSERT to stay well under DO SQLite's 100-parameter query limit.
export function seedSettings(db: DB, now = Date.now()): void {
  const CHUNK_SIZE = 10;
  for (let i = 0; i < settingKeys.length; i += CHUNK_SIZE) {
    const batch = settingKeys.slice(i, i + CHUNK_SIZE);
    db.insert(settings)
      .values(
        batch.map((key) => ({
          key,
          value: settingDefinitions[key].default,
          createdAt: now,
          updatedAt: now,
        })),
      )
      .onConflictDoNothing()
      .run();
  }
}
