import type { DB } from "@/server/db/client";
import { user } from "@/server/db/schema";
import { seedAttributes } from "@/server/db/seed/attributes";
import type { Actor } from "@/server/services/activity-log";
import { listAttributes } from "@/server/services/taxonomy";

/** Inserts an admin row so activity_log / stock_movements foreign keys are satisfied. */
export function makeActor(db: DB, id = "admin-1", name = "Asad Admin"): Actor {
  db.insert(user).values({ id, name, email: `${id}@zainwear.test`, role: "admin" }).onConflictDoNothing().run();
  return { id, name };
}

/** Seeds Size (S–XXL) and Colour (Black, White, Grey, Navy) and returns value ids by label. */
export function seedOptions(db: DB) {
  seedAttributes(db);
  const attrs = listAttributes(db);
  const pick = (slug: string) => Object.fromEntries(attrs.find((a) => a.slug === slug)!.values.map((v) => [v.value, v.id]));
  return { size: pick("size") as Record<string, number>, colour: pick("colour") as Record<string, number> };
}
