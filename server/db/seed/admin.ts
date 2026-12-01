import { eq } from "drizzle-orm";
import { createAuth } from "../../auth";
import type { DB } from "../client";
import { user } from "../schema";

// Creates the first admin from ADMIN_EMAIL / ADMIN_PASSWORD / ADMIN_NAME, only when the
// store has no admin yet. Change the password after the first sign-in.
export async function seedFirstAdmin(db: DB): Promise<string> {
  const hasAdmin = db.select({ id: user.id }).from(user).where(eq(user.role, "admin")).get();
  if (hasAdmin) return "admin already exists, skipped";

  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME?.trim() || "Store admin";
  if (!email || !password) return "ADMIN_EMAIL / ADMIN_PASSWORD not set, skipped";
  if (password.length < 10) throw new Error("ADMIN_PASSWORD must be at least 10 characters");

  await createAuth(db).api.createUser({ body: { email, password, name, role: "admin" } });
  return `created admin ${email}`;
}
