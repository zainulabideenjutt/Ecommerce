import { eq } from "drizzle-orm";
import type { DB } from "../db/client";
import { staffPermissions } from "../db/schema";
import { ALL_PERMISSIONS, normalizePermissions, type Permission } from "@/shared/permissions";

// FR-A8.3: per-staff permissions. Admins always have everything, so they keep no rows.

export function getStaffPermissions(db: DB, userId: string, role: string): Permission[] {
  if (role === "admin") return [...ALL_PERMISSIONS];
  const rows = db.select({ p: staffPermissions.permission }).from(staffPermissions).where(eq(staffPermissions.userId, userId)).all();
  return normalizePermissions(rows.map((r) => r.p));
}

export function getPermissionsByUser(db: DB): Map<string, Permission[]> {
  const map = new Map<string, string[]>();
  for (const row of db.select().from(staffPermissions).all()) {
    const list = map.get(row.userId) ?? [];
    list.push(row.permission);
    map.set(row.userId, list);
  }
  return new Map([...map].map(([id, list]) => [id, normalizePermissions(list)]));
}

/** Replaces a member's permissions; returns what was added and removed. */
export function setStaffPermissions(
  db: DB,
  userId: string,
  next: readonly string[],
): { added: Permission[]; removed: Permission[] } {
  const wanted = normalizePermissions(next);
  return db.transaction((tx) => {
    const current = normalizePermissions(
      tx.select({ p: staffPermissions.permission }).from(staffPermissions).where(eq(staffPermissions.userId, userId)).all().map((r) => r.p),
    );
    tx.delete(staffPermissions).where(eq(staffPermissions.userId, userId)).run();
    if (wanted.length > 0) {
      tx.insert(staffPermissions).values(wanted.map((permission) => ({ userId, permission }))).run();
    }
    return {
      added: wanted.filter((p) => !current.includes(p)),
      removed: current.filter((p) => !wanted.includes(p)),
    };
  });
}

export function clearStaffPermissions(db: DB, userId: string): void {
  db.delete(staffPermissions).where(eq(staffPermissions.userId, userId)).run();
}
