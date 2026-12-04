import type { DB } from "../client";
import { ensureNotificationTemplates } from "../../services/notifications";

// FR-A6.5: default order message templates. Adds missing rows only, so admin edits stay.
export function seedNotificationTemplates(db: DB, now = Date.now()): string {
  const created = ensureNotificationTemplates(db, now);
  return created ? `${created} created` : "already present";
}
