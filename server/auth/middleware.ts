import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { t } from "@/i18n";
import { AppError, forbidden } from "../lib/errors";
import { clientIp } from "../lib/rate-limit";
import type { Actor } from "../services/activity-log";
import { getAuth } from "./index";
import { isStaffRole, roles, type StaffRole, type statement } from "./permissions";

export interface StaffUser extends Actor {
  email: string;
  role: StaffRole;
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

type Resource = Exclude<keyof typeof statement, "user" | "session">;
type Action<R extends Resource> = (typeof statement)[R][number];

const unauthenticated = () => new AppError(401, "UNAUTHENTICATED", "Please sign in to continue.");

export async function getUserFromHeaders(headers: Headers): Promise<AuthenticatedUser | null> {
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
  const session = await getAuth().api.getSession({ headers });
  const user = session?.user;
  if (!user || user.banned || !isStaffRole(user.role)) return null;
  return { id: user.id, name: user.name, email: user.email, role: user.role };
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
  c.set("staff", { id: user.id, name: user.name, email: user.email, role: user.role });
  await next();
});

// Checks the signed-in staff member's role against the access-control statements (FR-A8.1).
export function requirePermission<R extends Resource>(resource: R, action: Action<R>) {
  return createMiddleware<AdminEnv>(async (c, next) => {
    const staff = c.get("staff");
    const result = roles[staff.role].authorize({ [resource]: [action] } as never);
    if (!result.success) throw forbidden();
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
