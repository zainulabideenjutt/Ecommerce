import { describe, expect, it } from "vitest";
import { firstAllowedHref, getAdminCommandRoutes, getVisibleNavGroups } from "@/components/admin/admin-nav";
import {
  ALL_PERMISSIONS,
  can,
  DEFAULT_STAFF_PERMISSIONS,
  isDefaultPermissionSet,
  normalizePermissions,
  permissionSections,
} from "@/shared/permissions";

const hrefs = (access: Parameters<typeof getVisibleNavGroups>[0]) =>
  getVisibleNavGroups(access).flatMap((g) => g.items.map((i) => i.href));

describe("permission catalog (FR-A8.3)", () => {
  it("defaults are what staff could do before: orders, returns, blacklist add, low stock, dashboard", () => {
    expect([...DEFAULT_STAFF_PERMISSIONS]).toEqual([
      "dashboard.view",
      "orders.view",
      "orders.status",
      "orders.edit",
      "orders.cancel",
      "returns.manage",
      "returns.refund",
      "blacklist.add",
      "inventory.view",
    ]);
    expect(new Set(ALL_PERMISSIONS).size).toBe(ALL_PERMISSIONS.length);
  });

  it("can(): admins pass everything, staff only what they hold (any of)", () => {
    expect(can({ role: "admin", permissions: [] }, "catalog.products")).toBe(true);
    expect(can({ role: "staff", permissions: ["orders.view"] }, "catalog.products")).toBe(false);
    expect(can({ role: "staff", permissions: ["orders.view"] }, "catalog.products", "orders.view")).toBe(true);
  });

  it("normalizes, detects the default set and lists sections", () => {
    expect(normalizePermissions(["orders.view", "nope", "dashboard.view", "orders.view"])).toEqual(["dashboard.view", "orders.view"]);
    expect(isDefaultPermissionSet([...DEFAULT_STAFF_PERMISSIONS].reverse())).toBe(true);
    expect(isDefaultPermissionSet(["orders.view"])).toBe(false);
    expect(permissionSections(["orders.view", "catalog.products", "catalog.import"])).toEqual(["Orders", "Catalog"]);
  });
});

describe("admin menu follows permissions", () => {
  it("staff with extra grants see those sections, never settings, reports, team or activity", () => {
    const list = hrefs({ role: "staff", permissions: ["orders.view", "catalog.products", "marketing.coupons", "content.messages"] });
    expect(list).toEqual(expect.arrayContaining(["/admin/orders", "/admin/products", "/admin/coupons", "/admin/messages"]));
    for (const locked of ["/admin/reports", "/admin/settings/store", "/admin/users", "/admin/activity"]) expect(list).not.toContain(locked);
    expect(list).not.toContain("/admin/returns");
    expect(list).not.toContain("/admin");
  });

  it("revoked sections disappear from the menu and command search", () => {
    const access = { role: "staff" as const, permissions: ["orders.view" as const] };
    expect(hrefs(access)).toEqual(["/admin/orders"]);
    expect(getAdminCommandRoutes(access).map((r) => r.href)).toEqual(["/admin/orders", "/admin/orders/pending", "/admin/profile"]);
  });

  it("firstAllowedHref sends staff without the dashboard to their first section", () => {
    expect(firstAllowedHref({ role: "staff", permissions: ["inventory.view"] })).toBe("/admin/inventory");
    expect(firstAllowedHref({ role: "staff", permissions: [] })).toBeNull();
  });
});
