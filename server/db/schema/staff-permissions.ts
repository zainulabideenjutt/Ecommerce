import { index, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth";

// What each Staff member may do in the admin panel (FR-A8.3). Admins don't need rows:
// they always have every permission. Keys are listed in shared/permissions.ts.
export const staffPermissions = sqliteTable(
  "staff_permissions",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    permission: text("permission").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.permission] }), index("staff_permissions_user_idx").on(t.userId)],
);
