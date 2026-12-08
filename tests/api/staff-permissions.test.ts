import { describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, staffPermissions } from "@/server/db/schema";
import { DEFAULT_STAFF_PERMISSIONS } from "@/shared/permissions";
import { authed, createUser, signIn } from "../setup/auth";

// FR-A8.3: admins grant and revoke individual permissions per staff member.

async function asAdmin() {
  await createUser("admin");
  return signIn("admin@zainwear.test");
}

const call = (cookie: string, method: string, path: string, body?: unknown) =>
  app.request(`/api/admin${path}`, authed(cookie, { method, body: body === undefined ? undefined : JSON.stringify(body) }));

describe("staff permissions (FR-A8.3)", () => {
  it("new staff get the default permissions; admins show every permission", async () => {
    const admin = await asAdmin();
    const res = await call(admin, "POST", "/users", { name: "Ayesha Khan", email: "ayesha@zainwear.test", password: "long-enough-pass", role: "staff" });
    expect(res.status).toBe(201);
    const created = await res.json();
    expect(created.permissions).toEqual([...DEFAULT_STAFF_PERMISSIONS]);

    const { users } = await (await call(admin, "GET", "/users")).json();
    const adminRow = users.find((u: { role: string }) => u.role === "admin");
    expect(adminRow.permissions.length).toBeGreaterThan(DEFAULT_STAFF_PERMISSIONS.length);

    const grant = getDb().select().from(activityLog).all().find((r) => r.action === "user.permissions_change");
    expect(grant?.meta).toMatchObject({ added: [...DEFAULT_STAFF_PERMISSIONS], removed: [] });
  });

  it("creates staff with a custom set and rejects unknown permissions", async () => {
    const admin = await asAdmin();
    const res = await call(admin, "POST", "/users", {
      name: "Hamza Ali",
      email: "hamza@zainwear.test",
      password: "long-enough-pass",
      role: "staff",
      permissions: ["orders.view", "catalog.products"],
    });
    expect((await res.json()).permissions).toEqual(["orders.view", "catalog.products"]);

    const bad = await call(admin, "POST", "/users", {
      name: "Bad",
      email: "bad@zainwear.test",
      password: "long-enough-pass",
      role: "staff",
      permissions: ["settings.update"],
    });
    expect(bad.status).toBe(422);
  });

  it("revoking and granting takes effect on the next request and is logged", async () => {
    const admin = await asAdmin();
    const staff = await createUser("staff");
    const staffCookie = await signIn("staff@zainwear.test");

    expect((await call(staffCookie, "GET", "/orders")).status).toBe(200);
    expect((await call(staffCookie, "GET", "/coupons")).status).toBe(403);

    const next = [...DEFAULT_STAFF_PERMISSIONS.filter((p) => p !== "orders.view"), "marketing.coupons"];
    const res = await call(admin, "PATCH", `/users/${staff.id}`, { permissions: next });
    expect(res.status).toBe(200);

    // Same session, new access: no sign-out needed.
    expect((await call(staffCookie, "GET", "/orders")).status).toBe(403);
    expect((await call(staffCookie, "GET", "/coupons")).status).toBe(200);

    const change = getDb()
      .select()
      .from(activityLog)
      .all()
      .filter((r) => r.action === "user.permissions_change")
      .at(-1);
    expect(change?.meta).toEqual({ added: ["marketing.coupons"], removed: ["orders.view"] });
  });

  it("each order action needs its own permission", async () => {
    const admin = await asAdmin();
    const staff = await createUser("staff", "staff@zainwear.test", ["orders.view"]);
    const cookie = await signIn("staff@zainwear.test");
    expect((await call(cookie, "POST", "/orders/999999/confirm", { via: "call" })).status).toBe(403);
    expect((await call(cookie, "POST", "/orders/999999/cancel", { reason: "Customer asked" })).status).toBe(403);
    expect((await call(cookie, "PATCH", "/orders/999999", { notes: "x" })).status).toBe(403);
    expect((await call(cookie, "POST", "/orders/999999/refunds", {})).status).toBe(403);
    // With the permission the request reaches the order (404: no such order).
    await call(admin, "PATCH", `/users/${staff.id}`, { permissions: ["orders.view", "orders.status"] });
    expect((await call(cookie, "POST", "/orders/999999/confirm", { via: "call" })).status).toBe(404);
  });

  it("settings, reports, team and activity log stay admin only whatever is granted", async () => {
    await asAdmin();
    await createUser("staff", "staff@zainwear.test", ["dashboard.view", "dashboard.sales", "catalog.import", "customers.edit"]);
    const cookie = await signIn("staff@zainwear.test");
    for (const path of ["/settings/store", "/settings/delivery", "/settings/payments", "/reports/sales", "/users", "/activity", "/notification-templates"]) {
      expect((await call(cookie, "GET", path)).status, path).toBe(403);
    }
    // Granted extras work.
    expect((await call(cookie, "GET", "/customers")).status).toBe(200);
    const dash = await (await call(cookie, "GET", "/dashboard")).json();
    expect(dash.sales).not.toBeNull();
  });

  it("staff without dashboard.view get 403 on the dashboard and no sales figures by default", async () => {
    await asAdmin();
    await createUser("staff");
    const cookie = await signIn("staff@zainwear.test");
    expect((await (await call(cookie, "GET", "/dashboard")).json()).sales).toBeNull();
    await createUser("staff", "packer@zainwear.test", ["orders.view"]);
    expect((await call(await signIn("packer@zainwear.test"), "GET", "/dashboard")).status).toBe(403);
  });

  it("making staff an admin clears their rows; making them staff again restores the defaults", async () => {
    const admin = await asAdmin();
    const staff = await createUser("staff", "staff@zainwear.test", ["orders.view"]);
    await call(admin, "PATCH", `/users/${staff.id}`, { role: "admin" });
    expect(getDb().select().from(staffPermissions).all().filter((r) => r.userId === staff.id)).toEqual([]);
    const back = await (await call(admin, "PATCH", `/users/${staff.id}`, { role: "staff" })).json();
    expect(back.permissions).toEqual([...DEFAULT_STAFF_PERMISSIONS]);
  });

  it("an admin can't change their own access, and staff can't change anyone's", async () => {
    const admin = await asAdmin();
    const { users } = await (await call(admin, "GET", "/users")).json();
    const self = await call(admin, "PATCH", `/users/${users[0].id}`, { permissions: ["orders.view"] });
    expect(self.status).toBe(422);

    const staff = await createUser("staff");
    const cookie = await signIn("staff@zainwear.test");
    expect((await call(cookie, "PATCH", `/users/${staff.id}`, { permissions: ["catalog.products"] })).status).toBe(403);
  });

  it("deleting a member removes their permissions", async () => {
    const admin = await asAdmin();
    const staff = await createUser("staff");
    expect((await call(admin, "DELETE", `/users/${staff.id}`)).status).toBe(204);
    expect(getDb().select().from(staffPermissions).all().filter((r) => r.userId === staff.id)).toEqual([]);
  });
});
