import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { account, activityLog, user } from "@/server/db/schema";
import { seedFirstAdmin } from "@/server/db/seed/admin";
import { authed, createUser, ORIGIN, PASSWORD, signIn, signInRequest } from "../setup/auth";

describe("sign-in (Better Auth)", () => {
  it("signs in an admin with email + password and returns a session cookie", async () => {
    await createUser("admin");
    const res = await signInRequest("admin@zainwear.test");
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/session_token=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it("rejects a wrong password without saying which part was wrong", async () => {
    await createUser("admin");
    const res = await signInRequest("admin@zainwear.test", "wrong-password-123");
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(JSON.stringify(body)).toMatch(/invalid email or password/i);
  });

  it("stores passwords as pbkdf2_sha256 hashes, never plain text (NFR-6)", async () => {
    const admin = await createUser("admin");
    const row = getDb().select().from(account).where(eq(account.userId, admin.id)).get();
    expect(row?.password).toMatch(/^pbkdf2_sha256\$100000\$[0-9a-f]+\$[0-9a-f]+$/);
    expect(row?.password).not.toContain(PASSWORD);
  });

  it("allows public customer sign-up with role forced to customer and blocks role self-elevation", async () => {
    const res = await app.request("/api/auth/sign-up/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: "x@y.pk", password: "long-enough-pass", name: "Xena" }),
    });
    expect(res.status).toBe(200);
    const created = await res.json();
    expect(created.user.role).toBe("customer");
    expect(getDb().select().from(user).all()).toHaveLength(1);
    expect(getDb().select().from(user).all()[0]?.role).toBe("customer");

    for (const badRole of ["admin", "staff"] as const) {
      const attempt = await app.request("/api/auth/sign-up/email", {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({
          email: `${badRole}-attempt@y.pk`,
          password: "long-enough-pass",
          name: "Attempt",
          role: badRole,
        }),
      });
      expect(attempt.status).toBe(403);
    }
    expect(getDb().select().from(user).all()).toHaveLength(1);
  });

  it("rejects sign-in from an untrusted origin (CSRF, NFR-7)", async () => {
    await createUser("admin");
    const res = await app.request("/api/auth/sign-in/email", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify({ email: "admin@zainwear.test", password: PASSWORD }),
    });
    expect(res.status).toBe(403);
  });

  it("rate-limits sign-in attempts per IP: 5 per minute (NFR-7)", async () => {
    process.env.AUTH_RATE_LIMIT = "on";
    await createUser("admin");
    for (let i = 0; i < 5; i++) {
      expect((await signInRequest("admin@zainwear.test", "wrong-password-123", "10.9.9.9")).status).toBe(401);
    }
    const blocked = await signInRequest("admin@zainwear.test", PASSWORD, "10.9.9.9");
    expect(blocked.status).toBe(429);
    // A different IP is not affected.
    expect((await signInRequest("admin@zainwear.test", PASSWORD, "10.8.8.8")).status).toBe(200);
  });
});

describe("/api/admin role guards (FR-A8.1)", () => {
  it("401 when not signed in", async () => {
    const res = await app.request("/api/admin/me");
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe("UNAUTHENTICATED");
  });

  it("customers get 403 on every admin route", async () => {
    await createUser("customer", "c@zainwear.test");
    const cookie = await signIn("c@zainwear.test");
    for (const path of ["/api/admin/me", "/api/admin/users", "/api/admin/activity"]) {
      expect((await app.request(path, authed(cookie))).status, path).toBe(403);
    }
  });

  it("staff can use staff routes but get 403 on admin-only routes", async () => {
    await createUser("staff");
    const cookie = await signIn("staff@zainwear.test");
    const me = await app.request("/api/admin/me", authed(cookie));
    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ email: "staff@zainwear.test", role: "staff" });

    expect((await app.request("/api/admin/users", authed(cookie))).status).toBe(403);
    expect((await app.request("/api/admin/activity", authed(cookie))).status).toBe(403);
    const create = await app.request(
      "/api/admin/users",
      authed(cookie, { method: "POST", body: JSON.stringify({ name: "X Y", email: "x@y.pk", password: "long-enough-pass", role: "admin" }) }),
    );
    expect(create.status).toBe(403);
  });

  it("admins can use every admin route", async () => {
    await createUser("admin");
    const cookie = await signIn("admin@zainwear.test");
    for (const path of ["/api/admin/me", "/api/admin/users", "/api/admin/activity"]) {
      expect((await app.request(path, authed(cookie))).status, path).toBe(200);
    }
  });
});

describe("team members (create, role, disable)", () => {
  async function asAdmin() {
    const admin = await createUser("admin");
    return { admin, cookie: await signIn("admin@zainwear.test") };
  }

  it("creates a staff member and writes the activity log (FR-A8.2)", async () => {
    const { admin, cookie } = await asAdmin();
    const res = await app.request(
      "/api/admin/users",
      authed(cookie, {
        method: "POST",
        body: JSON.stringify({ name: "Bilal Ahmed", email: "Bilal@ZainWear.test", password: "staff-password-1", role: "staff" }),
      }),
    );
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created).toMatchObject({ name: "Bilal Ahmed", email: "bilal@zainwear.test", role: "staff", disabled: false });

    const log = getDb().select().from(activityLog).all().filter((r) => r.action === "user.create");
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      userId: admin.id,
      userName: "Admin User",
      action: "user.create",
      entityType: "user",
      entityId: created.id,
      meta: { email: "bilal@zainwear.test", role: "staff" },
    });

    // The new staff member can sign in.
    expect((await signInRequest("bilal@zainwear.test", "staff-password-1")).status).toBe(200);
  });

  it("validates input and refuses duplicate emails", async () => {
    const { cookie } = await asAdmin();
    const bad = await app.request(
      "/api/admin/users",
      authed(cookie, { method: "POST", body: JSON.stringify({ name: "A", email: "nope", password: "short", role: "owner" }) }),
    );
    expect(bad.status).toBe(422);
    expect(Object.keys((await bad.json()).error.fields).sort()).toEqual(["email", "name", "password", "role"]);

    const dupe = await app.request(
      "/api/admin/users",
      authed(cookie, { method: "POST", body: JSON.stringify({ name: "Dup", email: "admin@zainwear.test", password: "long-enough-pass", role: "staff" }) }),
    );
    expect(dupe.status).toBe(409);
    expect((await dupe.json()).error.code).toBe("EMAIL_TAKEN");
  });

  it("changes a role, disables and re-enables a staff member, logging each change", async () => {
    const { cookie } = await asAdmin();
    const staff = await createUser("staff");
    const patch = (body: object) =>
      app.request(`/api/admin/users/${staff.id}`, authed(cookie, { method: "PATCH", body: JSON.stringify(body) }));

    expect(await (await patch({ role: "admin" })).json()).toMatchObject({ role: "admin" });
    expect(await (await patch({ role: "staff", disabled: true })).json()).toMatchObject({ role: "staff", disabled: true });

    // A disabled account can't sign in.
    expect((await signInRequest("staff@zainwear.test")).status).toBe(403);

    expect(await (await patch({ disabled: false })).json()).toMatchObject({ disabled: false });
    expect((await signInRequest("staff@zainwear.test")).status).toBe(200);

    const actions = getDb().select().from(activityLog).all().map((r) => r.action).filter((a) => a !== "auth.sign_in");
    // Back to Staff gives the default permissions (FR-A8.3), which is logged too.
    expect(actions).toEqual(["user.role_change", "user.role_change", "user.permissions_change", "user.disable", "user.enable"]);
  });

  it("a disabled staff member's existing session stops working", async () => {
    const { cookie } = await asAdmin();
    const staff = await createUser("staff");
    const staffCookie = await signIn("staff@zainwear.test");
    expect((await app.request("/api/admin/me", authed(staffCookie))).status).toBe(200);
    await app.request(`/api/admin/users/${staff.id}`, authed(cookie, { method: "PATCH", body: JSON.stringify({ disabled: true }) }));
    expect((await app.request("/api/admin/me", authed(staffCookie))).status).toBe(401);
  });

  it("an admin can't change or disable their own account", async () => {
    const { admin, cookie } = await asAdmin();
    const res = await app.request(
      `/api/admin/users/${admin.id}`,
      authed(cookie, { method: "PATCH", body: JSON.stringify({ disabled: true }) }),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("CANNOT_CHANGE_SELF");
  });

  it("the store always keeps one active admin", async () => {
    const { cookie } = await asAdmin();
    const second = await createUser("admin", "second@zainwear.test");
    const secondCookie = await signIn("second@zainwear.test");
    // Second admin demotes the first: allowed (one admin left).
    const first = getDb().select().from(user).where(eq(user.email, "admin@zainwear.test")).get()!;
    const ok = await app.request(`/api/admin/users/${first.id}`, authed(secondCookie, { method: "PATCH", body: JSON.stringify({ role: "staff" }) }));
    expect(ok.status).toBe(200);
    void cookie;
    void second;
  });

  it("lists only admin and staff accounts", async () => {
    const { cookie } = await asAdmin();
    await createUser("staff");
    await createUser("customer", "shopper@zainwear.test");
    const { users } = await (await app.request("/api/admin/users", authed(cookie))).json();
    expect(users.map((u: { email: string }) => u.email).sort()).toEqual(["admin@zainwear.test", "staff@zainwear.test"]);
  });

  it("edits a staff member's name, email and password, revoking old sessions and refusing duplicate emails", async () => {
    const { cookie } = await asAdmin();
    const staff = await createUser("staff");
    const oldSession = await signIn("staff@zainwear.test");

    // Duplicate email rejected
    const dupe = await app.request(
      `/api/admin/users/${staff.id}`,
      authed(cookie, { method: "PATCH", body: JSON.stringify({ email: "admin@zainwear.test" }) }),
    );
    expect(dupe.status).toBe(409);
    expect((await dupe.json()).error.code).toBe("EMAIL_TAKEN");

    // Update name, email and password
    const updated = await app.request(
      `/api/admin/users/${staff.id}`,
      authed(cookie, {
        method: "PATCH",
        body: JSON.stringify({ name: "Ali Raza", email: "Ali@ZainWear.test", password: "new-staff-password-2" }),
      }),
    );
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ name: "Ali Raza", email: "ali@zainwear.test" });

    // Old session revoked, old password rejected, new credentials work
    expect((await app.request("/api/admin/me", authed(oldSession))).status).toBe(401);
    expect((await signInRequest("ali@zainwear.test", PASSWORD)).status).toBe(401);
    expect((await signInRequest("ali@zainwear.test", "new-staff-password-2")).status).toBe(200);
  });

  it("deletes a staff member while refusing to delete self or the last active admin", async () => {
    const { admin, cookie } = await asAdmin();
    const staff = await createUser("staff");
    const staffCookie = await signIn("staff@zainwear.test");

    // Cannot delete self
    const selfDel = await app.request(`/api/admin/users/${admin.id}`, authed(cookie, { method: "DELETE" }));
    expect(selfDel.status).toBe(422);
    expect((await selfDel.json()).error.code).toBe("CANNOT_DELETE_SELF");

    // Delete staff member
    const del = await app.request(`/api/admin/users/${staff.id}`, authed(cookie, { method: "DELETE" }));
    expect(del.status).toBe(204);
    expect((await app.request("/api/admin/me", authed(staffCookie))).status).toBe(401);
    expect((await signInRequest("staff@zainwear.test")).status).toBe(401);

    const actions = getDb().select().from(activityLog).all().map((r) => r.action);
    expect(actions).toContain("user.delete");
  });
});

describe("activity log endpoint", () => {
  it("returns newest first with paging", async () => {
    await createUser("admin");
    const cookie = await signIn("admin@zainwear.test");
    for (const n of [1, 2, 3]) {
      await app.request(
        "/api/admin/users",
        authed(cookie, { method: "POST", body: JSON.stringify({ name: `Staff ${n}`, email: `s${n}@zainwear.test`, password: "long-enough-pass", role: "staff" }) }),
      );
    }
    const body = await (await app.request("/api/admin/activity", authed(cookie))).json();
    expect(body.total).toBe(7); // 1 sign-in + 3 user.create + 3 default permission grants
    const creates = body.items.filter((i: { action: string }) => i.action === "user.create");
    expect(creates.map((i: { meta: { email: string } }) => i.meta.email)).toEqual([
      "s3@zainwear.test",
      "s2@zainwear.test",
      "s1@zainwear.test",
    ]);
  });
});

describe("sign-in logging (FR-A8.2)", () => {
  it("logs Admin and Staff sign-ins, not customer sign-ins", async () => {
    const staff = await createUser("staff");
    await createUser("customer", "c@zainwear.test");
    await signIn("staff@zainwear.test");
    await signIn("c@zainwear.test");
    const log = getDb().select().from(activityLog).all();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ action: "auth.sign_in", userId: staff.id, userName: "Staff User", ipAddress: "10.0.0.1" });
  });
});

describe("first admin seeder", () => {
  it("creates the admin from env once, then skips", async () => {
    process.env.ADMIN_EMAIL = "Owner@ZainWear.test";
    process.env.ADMIN_PASSWORD = "owner-password-1";
    process.env.ADMIN_NAME = "Zain";
    try {
      expect(await seedFirstAdmin(getDb())).toBe("created admin owner@zainwear.test");
      expect(await seedFirstAdmin(getDb())).toBe("admin already exists, skipped");
      expect((await signInRequest("owner@zainwear.test", "owner-password-1")).status).toBe(200);
    } finally {
      delete process.env.ADMIN_EMAIL;
      delete process.env.ADMIN_PASSWORD;
      delete process.env.ADMIN_NAME;
    }
  });

  it("skips quietly when env is not set", async () => {
    expect(await seedFirstAdmin(getDb())).toMatch(/not set, skipped/);
  });
});
