import { app } from "@/server/app";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db/client";
import { setStaffPermissions } from "@/server/services/staff-permissions";
import { DEFAULT_STAFF_PERMISSIONS, type Permission } from "@/shared/permissions";

export const ORIGIN = "http://localhost:3000";
export const PASSWORD = "correct-horse-battery";

// Staff get the default permissions, like accounts made on the Team page (FR-A8.3).
export async function createUser(
  role: "admin" | "staff" | "customer",
  email = `${role}@zainwear.test`,
  permissions: readonly Permission[] = DEFAULT_STAFF_PERMISSIONS,
) {
  const { user } = await getAuth().api.createUser({
    body: { name: `${role[0]!.toUpperCase()}${role.slice(1)} User`, email, password: PASSWORD, role },
  });
  if (role === "staff") setStaffPermissions(getDb(), user.id, permissions);
  return user;
}

export function signInRequest(email: string, password = PASSWORD, ip = "10.0.0.1") {
  return app.request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": ip },
    body: JSON.stringify({ email, password }),
  });
}

// Signs in and returns the session cookie header for later requests.
export async function signIn(email: string, password = PASSWORD): Promise<string> {
  const res = await signInRequest(email, password);
  if (res.status !== 200) throw new Error(`sign-in failed: ${res.status} ${await res.text()}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  if (!cookie) throw new Error("no session cookie");
  return cookie;
}

export function authed(cookie: string, init: RequestInit = {}): RequestInit {
  return {
    ...init,
    headers: { origin: ORIGIN, "content-type": "application/json", ...init.headers, cookie },
  };
}
