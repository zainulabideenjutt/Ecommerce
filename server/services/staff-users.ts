import { and, asc, eq, inArray, ne, or, isNull } from "drizzle-orm";
import type { z } from "zod";
import type { DB } from "../db/client";
import { user } from "../db/schema";
import { getAuth } from "../auth";
import type { StaffRole } from "../auth/permissions";
import { createStaffUserSchema, updateStaffUserSchema, type StaffUserRow } from "@/shared/team";
import { AppError, notFound } from "../lib/errors";
import { logActivity, type Actor } from "./activity-log";
import { ALL_PERMISSIONS, DEFAULT_STAFF_PERMISSIONS, type Permission } from "@/shared/permissions";
import { clearStaffPermissions, getPermissionsByUser, setStaffPermissions } from "./staff-permissions";

const staffWhere = inArray(user.role, ["admin", "staff"]);

export function listStaffUsers(db: DB): StaffUserRow[] {
  const perms = getPermissionsByUser(db);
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
      permissions: u.role === "admin" ? [...ALL_PERMISSIONS] : (perms.get(u.id) ?? []),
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

function logPermissionChange(
  db: DB,
  actor: Actor,
  id: string,
  change: { added: Permission[]; removed: Permission[] },
  ipAddress: string | null | undefined,
) {
  if (change.added.length === 0 && change.removed.length === 0) return;
  logActivity(db, actor, {
    action: "user.permissions_change",
    entityType: "user",
    entityId: id,
    meta: { added: change.added, removed: change.removed },
    ipAddress,
  });
}

// FR-A8.1: an admin creates Admin or Staff accounts (public sign-up is off).
// FR-A8.3: new staff get the default permissions unless the admin picked others.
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
  if (input.role === "staff") {
    const granted = setStaffPermissions(db, created.id, input.permissions ?? DEFAULT_STAFF_PERMISSIONS);
    logPermissionChange(db, actor, created.id, granted, meta.ipAddress);
  }
  return listStaffUsers(db).find((u) => u.id === created.id)!;
}

// Edit details (name, email, password), change role, or disable/enable.
// An admin can't change their own role or disable their own account,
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
  // FR-A8.4: your own name, email and password change on My profile (password re-checked there).
  if (id === actor.id && (input.name !== undefined || input.email !== undefined || input.password !== undefined)) {
    throw new AppError(422, "USE_MY_PROFILE", "Change your own name, email and password on My profile.");
  }
  const changingOwnRoleOrStatus =
    id === actor.id &&
    ((input.role !== undefined && input.role !== target.role) || input.disabled !== undefined || input.permissions !== undefined);
  if (changingOwnRoleOrStatus) {
    throw new AppError(422, "CANNOT_CHANGE_SELF", "You can't change your own role, access or account status.");
  }
  const losesAdmin = target.role === "admin" && !target.disabled && (input.role === "staff" || input.disabled === true);
  if (losesAdmin && activeAdminCount(db, id) === 0) {
    throw new AppError(422, "LAST_ADMIN", "The store needs at least one active admin.");
  }

  const profileData: { name?: string; email?: string } = {};
  if (input.name !== undefined && input.name !== target.name) {
    profileData.name = input.name;
  }
  if (input.email !== undefined && input.email !== target.email) {
    const taken = db.select({ id: user.id }).from(user).where(and(eq(user.email, input.email), ne(user.id, id))).get();
    if (taken) {
      throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists.", {
        email: ["An account with this email already exists."],
      });
    }
    profileData.email = input.email;
  }

  const auth = getAuth();
  if (Object.keys(profileData).length > 0) {
    await auth.api.adminUpdateUser({ body: { userId: id, data: profileData }, headers: meta.headers });
    logActivity(db, actor, {
      action: "user.update",
      entityType: "user",
      entityId: id,
      meta: {
        changes: Object.keys(profileData),
        ...(profileData.email ? { email: profileData.email } : {}),
      },
      ipAddress: meta.ipAddress,
    });
  }

  if (input.password !== undefined) {
    await auth.api.setUserPassword({ body: { userId: id, newPassword: input.password }, headers: meta.headers });
    logActivity(db, actor, {
      action: "user.password_reset",
      entityType: "user",
      entityId: id,
      ipAddress: meta.ipAddress,
    });
  }

  // Revoke existing sessions when another member's email or password changes.
  if (id !== actor.id && (profileData.email !== undefined || input.password !== undefined)) {
    await auth.api.revokeUserSessions({ body: { userId: id }, headers: meta.headers });
  }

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

  // FR-A8.3: admins have everything, so their rows are dropped; someone made Staff
  // gets the list sent with the change, or the defaults.
  const finalRole = input.role ?? target.role;
  if (finalRole === "admin") {
    if (target.role !== "admin") clearStaffPermissions(db, id);
  } else if (input.permissions !== undefined || target.role === "admin") {
    const change = setStaffPermissions(db, id, input.permissions ?? DEFAULT_STAFF_PERMISSIONS);
    logPermissionChange(db, actor, id, change, meta.ipAddress);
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

export async function deleteStaffUser(
  db: DB,
  actor: Actor,
  id: string,
  meta: { headers: Headers; ipAddress?: string | null },
): Promise<void> {
  const target = listStaffUsers(db).find((u) => u.id === id);
  if (!target) throw notFound("That team member doesn't exist.");
  if (id === actor.id) {
    throw new AppError(422, "CANNOT_DELETE_SELF", "You can't delete your own account.");
  }
  if (target.role === "admin" && !target.disabled && activeAdminCount(db, id) === 0) {
    throw new AppError(422, "LAST_ADMIN", "The store needs at least one active admin.");
  }
  await getAuth().api.removeUser({ body: { userId: id }, headers: meta.headers });
  logActivity(db, actor, {
    action: "user.delete",
    entityType: "user",
    entityId: id,
    meta: { email: target.email, name: target.name, role: target.role },
    ipAddress: meta.ipAddress,
  });
}

export { createStaffUserSchema, updateStaffUserSchema, type StaffUserRow };
