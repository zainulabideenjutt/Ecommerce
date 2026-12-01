import type { DB } from "../client";
import { settings } from "../schema";
import { settingDefinitions, settingKeys } from "@/shared/settings";

// Writes each default once. Values the admin has changed are never overwritten.
// "delivery.charge_enabled" starts false: delivery is free at launch (FR-S.0).
export function seedSettings(db: DB, now = Date.now()): void {
  db.insert(settings)
    .values(
      settingKeys.map((key) => ({
        key,
        value: settingDefinitions[key].default,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoNothing()
    .run();
}
