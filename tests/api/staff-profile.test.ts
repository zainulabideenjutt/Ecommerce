import { describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, jobs } from "@/server/db/schema";
import { ORIGIN, PASSWORD, authed, createUser, signIn, signInRequest } from "../setup/auth";

// FR-A8.4: team members change their own details only on /admin/profile.

const call = (cookie: string, method: string, path: string, body?: unknown) =>
  app.request(path, authed(cookie, { method, body: body === undefined ? undefined : JSON.stringify(body) }));

const actions = () => getDb().select().from(activityLog).all().map((r) => r.action);

describe("my profile — admin (FR-A8.4)", () => {
  it("shows the profile and changes the name, logged", async () => {
    await createUser("admin");
    const cookie = await signIn("admin@zainwear.test");
    const profile = await (await call(cookie, "GET", "/api/admin/profile")).json();
    expect(profile).toMatchObject({ email: "admin@zainwear.test", role: "admin" });

    const res = await call(cookie, "PATCH", "/api/admin/profile", { name: "Zain Ul Abideen" });
    expect(res.status).toBe(200);
    expect((await res.json()).name).toBe("Zain Ul Abideen");
    expect(actions()).toContain("profile.update");
  });

  it("changes the email only with the current password; old address is told; other devices signed out", async () => {
    await createUser("admin");
    const cookie = await signIn("admin@zainwear.test");
    const otherDevice = await signIn("admin@zainwear.test");

    const wrong = await call(cookie, "POST", "/api/admin/profile/email", { email: "owner@zainwear.test", currentPassword: "not-it-at-all" });
    expect(wrong.status).toBe(422);
    expect((await wrong.json()).error.fields.currentPassword).toBeDefined();

    await createUser("customer", "taken@zainwear.test");
    expect((await call(cookie, "POST", "/api/admin/profile/email", { email: "taken@zainwear.test", currentPassword: PASSWORD })).status).toBe(409);

    const ok = await call(cookie, "POST", "/api/admin/profile/email", { email: "Owner@ZainWear.test", currentPassword: PASSWORD });
    expect(ok.status).toBe(200);
    expect((await ok.json()).email).toBe("owner@zainwear.test");

    // This browser stays signed in; the other one is signed out.
    expect((await call(cookie, "GET", "/api/admin/me")).status).toBe(200);
    expect((await call(otherDevice, "GET", "/api/admin/me")).status).toBe(401);
    expect((await signInRequest("owner@zainwear.test")).status).toBe(200);

    expect(actions()).toContain("profile.email_change");
    const notice = getDb().select().from(jobs).all().find((j) => JSON.stringify(j.payload).includes("email_changed"));
    expect(JSON.stringify(notice?.payload)).toContain("admin@zainwear.test");
  });

  it("can't change own email or password from the Team page", async () => {
    const admin = await createUser("admin");
    const cookie = await signIn("admin@zainwear.test");
    const res = await call(cookie, "PATCH", `/api/admin/users/${admin.id}`, { email: "x@zainwear.test" });
    expect(res.status).toBe(422);
    expect((await res.json()).error.code).toBe("USE_MY_PROFILE");
  });
});

describe("my profile — staff (FR-A8.4)", () => {
  it("staff change their password, not their name or email", async () => {
    await createUser("staff");
    const cookie = await signIn("staff@zainwear.test");
    expect((await call(cookie, "PATCH", "/api/admin/profile", { name: "New Name" })).status).toBe(403);
    expect((await call(cookie, "POST", "/api/admin/profile/email", { email: "me@zainwear.test", currentPassword: PASSWORD })).status).toBe(403);

    const otherDevice = await signIn("staff@zainwear.test");
    const res = await call(cookie, "POST", "/api/admin/profile/password", {
      currentPassword: PASSWORD,
      newPassword: "a-brand-new-password",
      revokeOtherSessions: true,
    });
    expect(res.status).toBe(200);
    expect((await call(otherDevice, "GET", "/api/admin/me")).status).toBe(401);
    expect((await call(cookie, "GET", "/api/admin/me")).status).toBe(200);
    expect((await signInRequest("staff@zainwear.test", "a-brand-new-password")).status).toBe(200);
    expect(actions()).toContain("profile.password_change");
  });

  it("rejects a wrong current password and reusing the same password", async () => {
    await createUser("staff");
    const cookie = await signIn("staff@zainwear.test");
    expect((await call(cookie, "POST", "/api/admin/profile/password", { currentPassword: "wrong-one-here", newPassword: "another-password-1" })).status).toBe(422);
    expect((await call(cookie, "POST", "/api/admin/profile/password", { currentPassword: PASSWORD, newPassword: PASSWORD })).status).toBe(422);
  });

  it("team accounts can't change their details through the store account or Better Auth directly", async () => {
    await createUser("staff");
    const cookie = await signIn("staff@zainwear.test");
    const viaStore = await call(cookie, "PATCH", "/api/me", { name: "Sneaky" });
    expect(viaStore.status).toBe(403);
    expect((await viaStore.json()).error.code).toBe("TEAM_ACCOUNT");
    expect((await call(cookie, "POST", "/api/me/password", { currentPassword: PASSWORD, newPassword: "something-else-1" })).status).toBe(403);

    for (const [path, body] of [
      ["/api/auth/update-user", { name: "Sneaky" }],
      ["/api/auth/change-email", { newEmail: "sneaky@zainwear.test" }],
      ["/api/auth/change-password", { currentPassword: PASSWORD, newPassword: "something-else-1" }],
    ] as const) {
      const res = await app.request(path, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", cookie }, body: JSON.stringify(body) });
      expect(res.status, path).toBe(403);
    }
  });

  it("customers still change their own name and password from the store", async () => {
    await createUser("customer", "cust@zainwear.test");
    const cookie = await signIn("cust@zainwear.test");
    expect((await call(cookie, "PATCH", "/api/me", { name: "Ayesha" })).status).toBe(200);
    expect((await call(cookie, "POST", "/api/me/password", { currentPassword: PASSWORD, newPassword: "customer-new-pass-1" })).status).toBe(200);
  });
});
