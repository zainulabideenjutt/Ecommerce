import { and, asc, eq, inArray, ne, or, isNull } from "drizzle-orm";
import type { z } from "zod";
import type { DB } from "../db/client";
import { user } from "../db/schema";
import { getAuth } from "../auth";
import type { StaffRole } from "../auth/permissions";
import { createStaffUserSchema, updateStaffUserSchema, type StaffUserRow } from "@/shared/team";
import { AppError, notFound } from "../lib/errors";
import { logActivity, type Actor } from "./activity-log";

const staffWhere = inArray(user.role, ["admin", "staff"]);

export function listStaffUsers(db: DB): StaffUserRow[] {
  return db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      banned: user.banned,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(staffWhere)
    .orderBy(asc(user.createdAt))
    .all()
    .map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role as StaffRole,
      disabled: Boolean(u.banned),
      createdAt: u.createdAt.getTime(),
    }));
}

function activeAdminCount(db: DB, exceptId?: string): number {
  return db
    .select({ id: user.id })
    .from(user)
    .where(
      and(
        eq(user.role, "admin"),
        or(eq(user.banned, false), isNull(user.banned)),
        exceptId ? ne(user.id, exceptId) : undefined,
      ),
    )
    .all().length;
}

// FR-A8.1: an admin creates Admin or Staff accounts (public sign-up is off).
export async function createStaffUser(
  db: DB,
  actor: Actor,
  input: z.infer<typeof createStaffUserSchema>,
  meta: { ipAddress?: string | null } = {},
): Promise<StaffUserRow> {
  const existing = db.select({ id: user.id }).from(user).where(eq(user.email, input.email)).get();
  if (existing) {
    throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists.", {
      email: ["An account with this email already exists."],
    });
  }
  const { user: created } = await getAuth().api.createUser({
    body: { name: input.name, email: input.email, password: input.password, role: input.role },
  });
  logActivity(db, actor, {
    action: "user.create",
    entityType: "user",
    entityId: created.id,
    meta: { email: input.email, role: input.role },
    ipAddress: meta.ipAddress,
  });
  return listStaffUsers(db).find((u) => u.id === created.id)!;
}

// Change role or disable/enable. An admin can't change or disable their own account,
// and the store always keeps at least one active admin.
export async function updateStaffUser(
  db: DB,
  actor: Actor,
  id: string,
  input: z.infer<typeof updateStaffUserSchema>,
  meta: { headers: Headers; ipAddress?: string | null },
): Promise<StaffUserRow> {
  const target = listStaffUsers(db).find((u) => u.id === id);
  if (!target) throw notFound("That team member doesn't exist.");
  if (id === actor.id) {
    throw new AppError(422, "CANNOT_CHANGE_SELF", "You can't change your own role or disable your own account.");
  }
  const losesAdmin = target.role === "admin" && !target.disabled && (input.role === "staff" || input.disabled === true);
  if (losesAdmin && activeAdminCount(db, id) === 0) {
    throw new AppError(422, "LAST_ADMIN", "The store needs at least one active admin.");
  }

  const auth = getAuth();
  if (input.role !== undefined && input.role !== target.role) {
    await auth.api.setRole({ body: { userId: id, role: input.role }, headers: meta.headers });
    logActivity(db, actor, {
      action: "user.role_change",
      entityType: "user",
      entityId: id,
      meta: { from: target.role, to: input.role },
      ipAddress: meta.ipAddress,
    });
  }
  if (input.disabled !== undefined && input.disabled !== target.disabled) {
    if (input.disabled) {
      await auth.api.banUser({ body: { userId: id, banReason: `Disabled by ${actor.name}` }, headers: meta.headers });
    } else {
      await auth.api.unbanUser({ body: { userId: id }, headers: meta.headers });
    }
    logActivity(db, actor, {
      action: input.disabled ? "user.disable" : "user.enable",
      entityType: "user",
      entityId: id,
      ipAddress: meta.ipAddress,
    });
  }
  return listStaffUsers(db).find((u) => u.id === id)!;
}

export { createStaffUserSchema, updateStaffUserSchema, type StaffUserRow };
