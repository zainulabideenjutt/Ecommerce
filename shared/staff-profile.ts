import { z } from "zod";
import type { Permission } from "./permissions";

// FR-A8.4: a team member's own sign-in details, changed only on /admin/profile.
// Admins change their name, email and password; staff change only their password
// (their name and email are managed by an admin on the Team page).

const password = z.string().min(10, "Use at least 10 characters").max(128);

export const updateOwnNameSchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(80),
});

export const changeOwnEmailSchema = z.object({
  email: z.email("Enter a valid email address").trim().toLowerCase(),
  currentPassword: z.string().min(1, "Enter your current password").max(128),
});

export const changeOwnPasswordSchema = z.object({
  currentPassword: z.string().min(1, "Enter your current password").max(128),
  newPassword: password,
  revokeOtherSessions: z.boolean().default(true),
});

export interface StaffProfileDTO {
  id: string;
  name: string;
  email: string;
  role: "admin" | "staff";
  permissions: Permission[];
  /** The sign-in before this one (unix ms), if any. */
  previousSignInAt: number | null;
  previousSignInIp: string | null;
}

/** Shown when a team account tries to change its details from the store's account pages. */
export const TEAM_PROFILE_MESSAGE = "Team accounts change their name, email and password in the admin panel, on My profile.";
