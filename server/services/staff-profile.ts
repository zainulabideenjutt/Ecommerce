import { and, desc, eq, ne } from "drizzle-orm";
import type { z } from "zod";
import { hashPassword, verifyPassword } from "../lib/password";
import { getAuth } from "../auth";
import type { StaffUser } from "../auth/middleware";
import type { DB } from "../db/client";
import { account, activityLog, session, user } from "../db/schema";
import { AppError, forbidden } from "../lib/errors";
import { getQueue } from "../queue";
import { drainSoon } from "../queue/drain";
import { logActivity } from "./activity-log";
import type { NotifySendPayload } from "./whatsapp";
import type { changeOwnEmailSchema, changeOwnPasswordSchema, StaffProfileDTO, updateOwnNameSchema } from "@/shared/staff-profile";

// FR-A8.4: a team member's own profile on /admin/profile. Admins may change their name,
// email and password; staff only their password. Every change is in the activity log.

type Meta = { headers: Headers; ipAddress?: string | null };

const wrongPassword = () =>
  new AppError(422, "VALIDATION_ERROR", "Your current password is incorrect.", {
    currentPassword: ["Your current password is incorrect."],
  });

export function getStaffProfile(db: DB, staff: StaffUser): StaffProfileDTO {
  // The newest sign-in is this session; show the one before it.
  const signIns = db
    .select({ createdAt: activityLog.createdAt, ip: activityLog.ipAddress })
    .from(activityLog)
    .where(and(eq(activityLog.userId, staff.id), eq(activityLog.action, "auth.sign_in")))
    .orderBy(desc(activityLog.createdAt))
    .limit(2)
    .all();
  const previous = signIns[1] ?? null;
  return {
    id: staff.id,
    name: staff.name,
    email: staff.email,
    role: staff.role,
    permissions: staff.permissions,
    previousSignInAt: previous?.createdAt ?? null,
    previousSignInIp: previous?.ip ?? null,
  };
}

async function checkCurrentPassword(db: DB, userId: string, currentPassword: string): Promise<{ accountId: string }> {
  const row = db
    .select({ id: account.id, password: account.password })
    .from(account)
    .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
    .get();
  if (!row?.password || !(await verifyPassword(row.password, currentPassword))) throw wrongPassword();
  return { accountId: row.id };
}

async function currentSessionToken(headers: Headers): Promise<string | null> {
  const s = await getAuth().api.getSession({ headers });
  return s?.session.token ?? null;
}

/** Signs the member out everywhere except the browser making this request. */
async function revokeOtherSessions(db: DB, userId: string, headers: Headers): Promise<void> {
  const token = await currentSessionToken(headers);
  db.delete(session)
    .where(token ? and(eq(session.userId, userId), ne(session.token, token)) : eq(session.userId, userId))
    .run();
}

export function updateOwnName(db: DB, staff: StaffUser, input: z.infer<typeof updateOwnNameSchema>, meta: Meta): StaffProfileDTO {
  if (staff.role !== "admin") throw forbidden("Your name is managed by your store admin.");
  if (input.name !== staff.name) {
    db.update(user).set({ name: input.name, updatedAt: new Date() }).where(eq(user.id, staff.id)).run();
    logActivity(db, { id: staff.id, name: input.name }, {
      action: "profile.update",
      entityType: "user",
      entityId: staff.id,
      meta: { from: staff.name, to: input.name },
      ipAddress: meta.ipAddress,
    });
  }
  return getStaffProfile(db, { ...staff, name: input.name });
}

export async function changeOwnEmail(
  db: DB,
  staff: StaffUser,
  input: z.infer<typeof changeOwnEmailSchema>,
  meta: Meta,
): Promise<StaffProfileDTO> {
  if (staff.role !== "admin") throw forbidden("Your email is managed by your store admin.");
  await checkCurrentPassword(db, staff.id, input.currentPassword);
  if (input.email === staff.email) {
    throw new AppError(422, "VALIDATION_ERROR", "That's already your email.", { email: ["That's already your email."] });
  }
  const taken = db.select({ id: user.id }).from(user).where(and(eq(user.email, input.email), ne(user.id, staff.id))).get();
  if (taken) {
    throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists.", {
      email: ["An account with this email already exists."],
    });
  }
  db.update(user).set({ email: input.email, updatedAt: new Date() }).where(eq(user.id, staff.id)).run();
  await revokeOtherSessions(db, staff.id, meta.headers);
  logActivity(db, staff, {
    action: "profile.email_change",
    entityType: "user",
    entityId: staff.id,
    meta: { from: staff.email, to: input.email },
    ipAddress: meta.ipAddress,
  });
  // Tell the old address, so a takeover can't go unnoticed.
  await getQueue().enqueue<NotifySendPayload>("notify.send", {
    channel: "email",
    event: "email_changed",
    to: staff.email,
    subject: "Your Zain Wear admin email was changed",
    body: `The sign-in email for your Zain Wear admin account was changed to ${input.email}. If you didn't do this, contact your store admin straight away.`,
  });
  drainSoon();
  return getStaffProfile(db, { ...staff, email: input.email });
}

export async function changeOwnPassword(
  db: DB,
  staff: StaffUser,
  input: z.infer<typeof changeOwnPasswordSchema>,
  meta: Meta,
): Promise<void> {
  const { accountId } = await checkCurrentPassword(db, staff.id, input.currentPassword);
  if (input.newPassword === input.currentPassword) {
    throw new AppError(422, "VALIDATION_ERROR", "Choose a password you haven't just used.", {
      newPassword: ["Choose a password you haven't just used."],
    });
  }
  db.update(account).set({ password: await hashPassword(input.newPassword), updatedAt: new Date() }).where(eq(account.id, accountId)).run();
  if (input.revokeOtherSessions) await revokeOtherSessions(db, staff.id, meta.headers);
  logActivity(db, staff, {
    action: "profile.password_change",
    entityType: "user",
    entityId: staff.id,
    meta: { otherDevicesSignedOut: input.revokeOtherSessions },
    ipAddress: meta.ipAddress,
  });
}
