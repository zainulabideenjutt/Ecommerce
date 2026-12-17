import { describe, expect, it } from "vitest";
import { resolveAdminRedirect, safeRedirectPath } from "@/shared/safe-redirect";

// Return-to-page after sign-in (NFR-7: no open redirects).
describe("resolveAdminRedirect", () => {
  it("returns to the admin page that was opened, query included", () => {
    expect(resolveAdminRedirect("/admin/orders/42")).toBe("/admin/orders/42");
    expect(resolveAdminRedirect("/admin/orders?status=pending_confirmation&page=2")).toBe("/admin/orders?status=pending_confirmation&page=2");
    expect(resolveAdminRedirect("/admin")).toBe("/admin");
  });

  it("falls back to the dashboard for anything outside the admin panel or unsafe", () => {
    for (const bad of [undefined, null, "", "/account", "/administrator", "/admin-evil", "https://evil.com/admin", "//evil.com/admin", "/\\evil.com", "/admin/../account", "/admin/%2e%2e/account", "javascript:alert(1)", "/admin/\u0000x"]) {
      expect(resolveAdminRedirect(bad as string | undefined)).toBe("/admin");
    }
  });

  it("never sends the visitor back to the login page", () => {
    expect(resolveAdminRedirect("/admin/login")).toBe("/admin");
    expect(resolveAdminRedirect("/admin/login/?next=/admin")).toBe("/admin");
  });
});

describe("safeRedirectPath", () => {
  it("keeps same-site paths and rejects other sites", () => {
    expect(safeRedirectPath("/orders/recent", { fallback: "/x" })).toBe("/orders/recent");
    expect(safeRedirectPath("http://evil.com", { fallback: "/x" })).toBe("/x");
  });
});
