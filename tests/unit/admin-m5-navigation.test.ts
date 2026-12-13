import { describe, expect, it } from "vitest";
import {
  ADMIN_NAV_GROUPS,
  getAdminCommandRoutes,
  getVisibleNavGroups,
  resolveAdminBreadcrumbs,
} from "@/components/admin/admin-nav";

describe("M5 Admin Navigation & Role Scoping (FR-A8.1)", () => {
  describe("AppSidebar role filtering", () => {
    it("exposes all 7 collapsible groups and M5 admin routes for admin users", () => {
      expect(ADMIN_NAV_GROUPS).toHaveLength(7);
      const groups = getVisibleNavGroups("admin");
      expect(groups).toHaveLength(7);

      const hrefs = groups.flatMap((g) => g.items.map((i) => i.href));
      expect(hrefs).toEqual(
        expect.arrayContaining([
          "/admin",
          "/admin/orders",
          "/admin/customers",
          "/admin/blacklist",
          "/admin/products",
          "/admin/categories",
          "/admin/brands",
          "/admin/attributes",
          "/admin/tags",
          "/admin/inventory",
          "/admin/coupons",
          "/admin/home-sections",
          "/admin/pages",
          "/admin/faqs",
          "/admin/messages",
          "/admin/settings/store",
          "/admin/settings/delivery",
          "/admin/settings/payments",
          "/admin/users",
          "/admin/activity",
        ]),
      );
    });

    it("hides all admin-only sections and M5 admin routes from staff users", () => {
      const groups = getVisibleNavGroups("staff");
      const hrefs = groups.flatMap((g) => g.items.map((i) => i.href));

      expect(hrefs).toEqual(["/admin", "/admin/orders", "/admin/returns", "/admin/blacklist", "/admin/inventory"]);

      for (const forbidden of [
        "/admin/customers",
        "/admin/coupons",
        "/admin/settings/payments",
        "/admin/settings/store",
        "/admin/settings/delivery",
        "/admin/products",
        "/admin/users",
        "/admin/activity",
        "/admin/banners",
        "/admin/messages",
      ]) {
        expect(hrefs).not.toContain(forbidden);
      }
    });
  });

  describe("resolveAdminBreadcrumbs", () => {
    it.each([
      ["/admin", ["Overview", "Dashboard"]],
      ["/admin/orders", ["Sales", "Orders"]],
      ["/admin/orders/pending", ["Sales", "Orders", "Pending confirmation"]],
      ["/admin/orders/10234", ["Sales", "Orders", "#10234"]],
      ["/admin/orders/10234/edit", ["Sales", "Orders", "#10234", "Edit"]],
      ["/admin/orders/10234/refund", ["Sales", "Orders", "#10234", "Refund"]],
      ["/admin/returns", ["Sales", "Returns"]],
      ["/admin/returns/12", ["Sales", "Returns", "#R12"]],
      ["/admin/returns/12/replacement", ["Sales", "Returns", "#R12", "Create replacement order"]],
      ["/admin/customers", ["Sales", "Customers"]],
      ["/admin/customers/42", ["Sales", "Customers", "Customer #42"]],
      ["/admin/blacklist", ["Sales", "Blacklist"]],
      ["/admin/blacklist/new", ["Sales", "Blacklist", "New"]],
      ["/admin/products", ["Catalog", "Products"]],
      ["/admin/products/new", ["Catalog", "Products", "Add product"]],
      ["/admin/products/99", ["Catalog", "Products", "Edit"]],
      ["/admin/inventory", ["Catalog", "Low stock"]],
      ["/admin/coupons", ["Marketing", "Coupons"]],
      ["/admin/coupons/new", ["Marketing", "Coupons", "New"]],
      ["/admin/coupons/7", ["Marketing", "Coupons", "Edit"]],
      ["/admin/settings/store", ["Settings", "Store"]],
      ["/admin/settings/delivery", ["Settings", "Delivery"]],
      ["/admin/settings/delivery/zones/new", ["Settings", "Delivery", "Add zone"]],
      ["/admin/settings/delivery/zones/3", ["Settings", "Delivery", "Edit zone"]],
      ["/admin/settings/payments", ["Settings", "Payments"]],
      ["/admin/settings/notifications/whatsapp", ["Settings", "Notifications", "WhatsApp"]],
      ["/admin/users", ["Team"]],
      ["/admin/activity", ["Team", "Activity log"]],
    ])("maps %s to %j", (pathname, expectedLabels) => {
      const crumbs = resolveAdminBreadcrumbs(pathname);
      expect(crumbs.map((c) => c.label)).toEqual(expectedLabels);
    });
  });

  describe("getAdminCommandRoutes", () => {
    it("filters admin-only command palette routes for staff", () => {
      const staffRoutes = getAdminCommandRoutes("staff");
      const staffHrefs = staffRoutes.map((r) => r.href);

      expect(staffHrefs).toEqual([
        "/admin",
        "/admin/orders",
        "/admin/orders/pending",
        "/admin/returns",
        "/admin/blacklist",
        "/admin/inventory",
        "/admin/profile",
      ]);

      const adminRoutes = getAdminCommandRoutes("admin");
      const adminHrefs = adminRoutes.map((r) => r.href);
      expect(adminHrefs).toEqual(
        expect.arrayContaining([
          "/admin/customers",
          "/admin/products",
          "/admin/products/new",
          "/admin/coupons",
          "/admin/coupons/new",
          "/admin/settings/payments",
          "/admin/users",
        ]),
      );
    });
  });
});
