import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { en } from "@/i18n/messages/en";

const ROOT = process.cwd();

const mockRedirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});
const mockGetUserFromHeaders = vi.fn();

const mockCurrentRequestPath = vi.fn(async () => "/account/orders");

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
}));

vi.mock("@/server/auth/request-path", () => ({
  currentRequestPath: () => mockCurrentRequestPath(),
}));

vi.mock("@/server/auth/middleware", () => ({
  getUserFromHeaders: (...args: unknown[]) => mockGetUserFromHeaders(...args),
}));

function collectFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("M4 Auth Guard (`requireCustomerPage`)", () => {
  beforeEach(() => {
    mockRedirect.mockClear();
    mockGetUserFromHeaders.mockReset();
  });

  it("redirects unauthenticated visitors to /account with safe ?next=", async () => {
    const { requireCustomerPage } = await import("@/components/store/account/auth-guard");
    mockGetUserFromHeaders.mockResolvedValue(null);

    mockCurrentRequestPath.mockResolvedValue("/account/orders");
    await expect(requireCustomerPage()).rejects.toThrow(
      "NEXT_REDIRECT:/account?next=%2Faccount%2Forders",
    );
    expect(mockRedirect).toHaveBeenCalledWith("/account?next=%2Faccount%2Forders");

    mockCurrentRequestPath.mockResolvedValue("https://evil.example");
    await expect(requireCustomerPage()).rejects.toThrow(
      "NEXT_REDIRECT:/account",
    );
  });

  it("returns authenticated user when session is valid", async () => {
    const { requireCustomerPage } = await import("@/components/store/account/auth-guard");
    const user = {
      id: "cust_1",
      name: "Bilal Raza",
      email: "bilal@example.pk",
      role: "customer",
      phoneNumber: "+923001234567",
      phoneNumberVerified: true,
      banned: false,
    };
    mockGetUserFromHeaders.mockResolvedValue(user);

    await expect(requireCustomerPage()).resolves.toEqual(user);
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});

describe("M4 Routes, Hygiene & Contract Compliance", () => {
  it("provides every required route page and loading.tsx skeleton without account/layout.tsx", () => {
    const expectedRoutes = [
      "app/account/page.tsx",
      "app/account/loading.tsx",
      "app/(store)/account/forgot-password/page.tsx",
      "app/(store)/account/forgot-password/loading.tsx",
      "app/(store)/account/verify-phone/page.tsx",
      "app/(store)/account/verify-phone/loading.tsx",
      "app/(store)/account/(portal)/orders/page.tsx",
      "app/(store)/account/(portal)/orders/loading.tsx",
      "app/(store)/account/(portal)/addresses/page.tsx",
      "app/(store)/account/(portal)/addresses/loading.tsx",
      "app/(store)/account/(portal)/wishlist/page.tsx",
      "app/(store)/account/(portal)/wishlist/loading.tsx",
      "app/(store)/account/(portal)/layout.tsx",
      "app/(store)/account/(portal)/profile/page.tsx",
      "app/(store)/account/(portal)/profile/loading.tsx",
    ];

    for (const rel of expectedRoutes) {
      expect(existsSync(path.join(ROOT, rel)), `Missing ${rel}`).toBe(true);
    }

    // Legacy separate login/register routes must be removed.
    for (const removedRel of [
      "app/(store)/account/login/page.tsx",
      "app/(store)/account/register/page.tsx",
      "app/admin/login/page.tsx",
      "app/(store)/account/(portal)/page.tsx",
    ]) {
      expect(existsSync(path.join(ROOT, removedRel)), `Should be removed: ${removedRel}`).toBe(false);
    }

    // Never create app/(store)/account/layout.tsx (would wrap auth pages and collide with per-page auth).
    // The sidebar layout lives in the (portal) group, which holds only the signed-in sections.
    expect(existsSync(path.join(ROOT, "app/(store)/account/layout.tsx"))).toBe(false);
  });

  it("enforces protected vs guest-accessible pages and zero fake data or Stitch M3 hex drift", () => {
    const accountFiles = [
      ...collectFiles(path.join(ROOT, "app/account")),
      ...collectFiles(path.join(ROOT, "app/(store)/account")),
      ...collectFiles(path.join(ROOT, "components/store/account")),
    ];
    expect(accountFiles.length).toBeGreaterThanOrEqual(25);

    const i18nKeys = new Set(Object.keys(en));

    for (const file of accountFiles) {
      const content = readFileSync(file, "utf8");
      const rel = path.relative(ROOT, file);

      // Zero SMS references (D7 WhatsApp + Email only)
      expect(content, `${rel} contains forbidden SMS reference`).not.toMatch(/\bsms\b/i);

      // Zero barrel lucide-react imports
      expect(content, `${rel} has barrel lucide-react import`).not.toMatch(/from\s+["']lucide-react["']/);

      // Zero Stitch Material 3 hex drift or fake tracking IDs
      expect(content, `${rel} contains Stitch M3 hex drift`).not.toMatch(/#(fcf8fb|515154|006a63|ba1a1a)/i);
      expect(content, `${rel} contains fake tracking #LEP-78451209`).not.toContain("LEP-78451209");

      // Verify all literal t("...") keys exist in en.ts
      for (const match of content.matchAll(/\bt\(\s*["']([^"']+)["']/g)) {
        const key = match[1]!;
        expect(i18nKeys.has(key), `${rel} references missing i18n key "${key}"`).toBe(true);
      }
    }

    // Wishlist page must remain guest-accessible (no requireCustomerPage).
    const wishlistPage = readFileSync(path.join(ROOT, "app/(store)/account/(portal)/wishlist/page.tsx"), "utf8");
    expect(wishlistPage).not.toContain("requireCustomerPage");

    // Protected account pages must invoke requireCustomerPage.
    for (const protectedRel of [
      "app/(store)/account/(portal)/orders/page.tsx",
      "app/(store)/account/(portal)/addresses/page.tsx",
      "app/(store)/account/(portal)/profile/page.tsx",
    ]) {
      const src = readFileSync(path.join(ROOT, protectedRel), "utf8");
      expect(src, `${protectedRel} must enforce requireCustomerPage`).toContain("requireCustomerPage");
    }

    // Addresses view must use inline form (no Dialog/Sheet form modal).
    const addressesSrc = readFileSync(
      path.join(ROOT, "components/store/account/account-addresses.tsx"),
      "utf8",
    );
    expect(addressesSrc).not.toContain("@/components/ui/dialog");
    expect(addressesSrc).not.toContain("@/components/ui/sheet");

    // Auth view must gate Google button behind googleEnabled.
    const authViewSrc = readFileSync(
      path.join(ROOT, "components/store/account/customer-auth-view.tsx"),
      "utf8",
    );
    expect(authViewSrc).toContain("googleEnabled ?");

    // Wishlist view must enforce 44x44px (size-11 / min-h-11 / min-w-11) hit targets, flex-wrap pills, and filled heart.
    const wishlistViewSrc = readFileSync(
      path.join(ROOT, "components/store/account/wishlist-view.tsx"),
      "utf8",
    );
    expect(wishlistViewSrc).toContain("size-11");
    expect(wishlistViewSrc).toContain("min-h-11");
    expect(wishlistViewSrc).toContain("min-w-11");
    expect(wishlistViewSrc).toContain("flex-wrap");
    expect(wishlistViewSrc).toContain("fill-current");
    expect(wishlistViewSrc).not.toContain("grid grid-cols-4");
    expect(wishlistViewSrc).toMatch(/role="group"[\s\S]{0,120}flex-wrap/);

    // Dashboard Recent Orders table must collapse below lg (not md).
    const dashboardSrc = readFileSync(
      path.join(ROOT, "components/store/account/account-dashboard.tsx"),
      "utf8",
    );
    expect(dashboardSrc).toContain("lg:block");
    expect(dashboardSrc).toContain("lg:hidden");
    expect(dashboardSrc).not.toContain("md:block");
    expect(dashboardSrc).not.toContain("md:hidden");

    // Inline links & auth tabs must enforce min-h-11 below lg.
    const profileSecuritySrc = readFileSync(
      path.join(ROOT, "components/store/account/profile-security-forms.tsx"),
      "utf8",
    );
    expect(profileSecuritySrc).toContain("min-h-11");

    const trackerCardSrc = readFileSync(
      path.join(ROOT, "components/store/account/order-tracker-card.tsx"),
      "utf8",
    );
    expect(trackerCardSrc).toContain("min-h-11");
    expect(authViewSrc).toContain("min-h-11");

    // AuthShell must include dark-mode hairline shadow-card.
    const authShellSrc = readFileSync(
      path.join(ROOT, "components/store/account/auth-shell.tsx"),
      "utf8",
    );
    expect(authShellSrc).toContain("shadow-card");

    // The account sidebar is drawn once by the portal layout, not by each section view.
    expect(addressesSrc).not.toContain("<AccountShell");
    const portalLayoutSrc = readFileSync(
      path.join(ROOT, "app/(store)/account/(portal)/layout.tsx"),
      "utf8",
    );
    expect(portalLayoutSrc).toContain("<AccountShell");
  });
});
