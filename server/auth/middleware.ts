import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { t } from "@/i18n";
import { AppError, forbidden } from "../lib/errors";
import { clientIp } from "../lib/rate-limit";
import type { Actor } from "../services/activity-log";
import { getAuth } from "./index";
import { can, type Permission } from "@/shared/permissions";
import { getDb } from "../db/client";
import { getStaffPermissions } from "../services/staff-permissions";
import { isStaffRole, type StaffRole } from "./permissions";

export interface StaffUser extends Actor {
  email: string;
  role: StaffRole;
  /** Effective permissions (FR-A8.3): every permission for admins, stored ones for staff. */
  permissions: Permission[];
}

export interface AuthenticatedUser {
  id: string;
  name: string;
  email: string;
  role: string;
  phoneNumber: string | null;
  phoneNumberVerified: boolean;
  banned: boolean;
}

export type AdminEnv = { Variables: { staff: StaffUser } };
export type AuthEnv = { Variables: { user: AuthenticatedUser } };

function toStaffUser(user: { id: string; name: string; email: string; role: StaffRole }): StaffUser {
  // Read on every request, so a revoked permission stops working immediately.
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    permissions: getStaffPermissions(getDb(), user.id, user.role),
  };
}

const unauthenticated = () => new AppError(401, "UNAUTHENTICATED", "Please sign in to continue.");

function hasSessionCookie(headers: Headers): boolean {
  const cookie = headers.get("cookie");
  return Boolean(cookie && /(?:^|;\s*)(?:__Secure-)?better-auth\./.test(cookie));
}

export async function getUserFromHeaders(headers: Headers): Promise<AuthenticatedUser | null> {
  if (!hasSessionCookie(headers)) return null;
  const session = await getAuth().api.getSession({ headers });
  const u = session?.user;
  if (!u || u.banned) return null;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role ?? "customer",
    phoneNumber: u.phoneNumber ?? null,
    phoneNumberVerified: Boolean(u.phoneNumberVerified),
    banned: Boolean(u.banned),
  };
}

export async function getStaffFromHeaders(headers: Headers): Promise<StaffUser | null> {
  if (!hasSessionCookie(headers)) return null;
  const session = await getAuth().api.getSession({ headers });
  const user = session?.user;
  if (!user || user.banned || !isStaffRole(user.role)) return null;
  return toStaffUser({ id: user.id, name: user.name, email: user.email, role: user.role });
}

// Any signed-in, non-banned user (customer, staff, or admin).
export const requireAuth = createMiddleware<AuthEnv>(async (c, next) => {
  const session = await getAuth().api.getSession({ headers: c.req.raw.headers });
  const u = session?.user;
  if (!u) throw unauthenticated();
  if (u.banned) throw forbidden(t("auth.error.banned"));
  c.set("user", {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role ?? "customer",
    phoneNumber: u.phoneNumber ?? null,
    phoneNumberVerified: Boolean(u.phoneNumberVerified),
    banned: false,
  });
  await next();
});

// Signed-in Admin or Staff only (Better Auth session cookie). 401 if not signed in, 403 for customers.
export const requireStaff = createMiddleware<AdminEnv>(async (c, next) => {
  const session = await getAuth().api.getSession({ headers: c.req.raw.headers });
  const user = session?.user;
  if (!user) throw unauthenticated();
  if (user.banned || !isStaffRole(user.role)) throw forbidden();
  c.set("staff", toStaffUser({ id: user.id, name: user.name, email: user.email, role: user.role }));
  await next();
});

// Passes when the signed-in member holds any of the listed permissions (FR-A8.3).
// Admins always pass. Settings, reports, team and activity stay behind requireAdmin.
export function requirePermission(...anyOf: Permission[]) {
  return createMiddleware<AdminEnv>(async (c, next) => {
    if (!can(c.get("staff"), ...anyOf)) throw forbidden();
    await next();
  });
}

export const requireAdmin = createMiddleware<AdminEnv>(async (c, next) => {
  if (c.get("staff").role !== "admin") throw forbidden();
  await next();
});

export function requestIp(c: Context): string | null {
  const ip = clientIp(c);
  return ip === "unknown" ? null : ip;
}
