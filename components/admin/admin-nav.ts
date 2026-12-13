import type { MessageKey } from "@/i18n";
import { can, DEFAULT_STAFF_PERMISSIONS, type Permission, type PermissionHolder } from "@/shared/permissions";

export type AdminRole = "admin" | "staff";

/** A role alone means a staff member with the default permissions. */
export type AdminAccess = AdminRole | PermissionHolder;

function toHolder(access: AdminAccess): PermissionHolder {
  return typeof access === "string" ? { role: access, permissions: DEFAULT_STAFF_PERMISSIONS } : access;
}

/** FR-A8.3: admin-only areas, or areas that need any one of these permissions. */
function allowed(access: AdminAccess, rule: { adminOnly?: boolean; anyOf?: readonly Permission[] }): boolean {
  const holder = toHolder(access);
  if (holder.role === "admin") return true;
  if (rule.adminOnly) return false;
  return rule.anyOf ? can(holder, ...rule.anyOf) : true;
}

export interface AdminNavItemMeta {
  href: string;
  labelKey: MessageKey;
  /** Never shown to staff: settings, reports, team, activity log (FR-A8.1). */
  adminOnly?: boolean;
  anyOf?: readonly Permission[];
  pendingBadge?: boolean;
  unreadBadge?: boolean;
  reviewBadge?: boolean;
}

export interface AdminNavGroupMeta {
  labelKey: MessageKey;
  items: AdminNavItemMeta[];
}

// Staff see only the sections their permissions allow (FR-A8.3); reports, settings and the team stay admin only (FR-A8.1).
export const ADMIN_NAV_GROUPS: AdminNavGroupMeta[] = [
  {
    labelKey: "admin.group.overview",
    items: [
      { href: "/admin", labelKey: "admin.nav.dashboard", anyOf: ["dashboard.view"] },
      // FR-A7.1, FR-A8.1: Staff can't see reports.
      { href: "/admin/reports", labelKey: "admin.nav.reports", adminOnly: true },
    ],
  },
  {
    labelKey: "adminOrders.ui.nav.group",
    items: [
      { href: "/admin/orders", labelKey: "adminOrders.ui.nav.orders", pendingBadge: true, anyOf: ["orders.view"] },
      { href: "/admin/returns", labelKey: "returns.ui.nav", anyOf: ["returns.manage", "returns.refund"] },
      { href: "/admin/customers", labelKey: "admin.nav.customers", anyOf: ["customers.view", "customers.edit"] },
      { href: "/admin/blacklist", labelKey: "adminOrders.ui.nav.blacklist", anyOf: ["blacklist.add", "blacklist.remove"] },
    ],
  },
  {
    labelKey: "admin.group.catalog",
    items: [
      { href: "/admin/products", labelKey: "admin.nav.products", anyOf: ["catalog.products"] },
      { href: "/admin/categories", labelKey: "admin.nav.categories", anyOf: ["catalog.taxonomy"] },
      { href: "/admin/brands", labelKey: "admin.nav.brands", anyOf: ["catalog.taxonomy"] },
      { href: "/admin/attributes", labelKey: "admin.nav.attributes", anyOf: ["catalog.attributes"] },
      { href: "/admin/tags", labelKey: "admin.nav.tags", anyOf: ["catalog.attributes"] },
      { href: "/admin/inventory", labelKey: "admin.nav.inventory", anyOf: ["inventory.view", "inventory.adjust"] },
    ],
  },
  {
    labelKey: "admin.group.marketing",
    items: [
      { href: "/admin/coupons", labelKey: "admin.nav.coupons", anyOf: ["marketing.coupons"] },
      { href: "/admin/home-sections", labelKey: "admin.nav.homeSections", anyOf: ["marketing.storefront"] },
      { href: "/admin/reviews", labelKey: "reviews.admin.nav", reviewBadge: true, anyOf: ["marketing.reviews"] },
    ],
  },
  {
    labelKey: "content.ui.nav.group",
    items: [
      { href: "/admin/pages", labelKey: "content.ui.nav.pages", anyOf: ["content.pages"] },
      { href: "/admin/faqs", labelKey: "content.ui.nav.faqs", anyOf: ["content.pages"] },
      { href: "/admin/messages", labelKey: "content.ui.nav.messages", unreadBadge: true, anyOf: ["content.messages"] },
    ],
  },
  {
    labelKey: "settings.ui.nav.group",
    items: [
      { href: "/admin/settings/store", labelKey: "settings.ui.nav.store", adminOnly: true },
      { href: "/admin/settings/delivery", labelKey: "settings.ui.nav.delivery", adminOnly: true },
      { href: "/admin/settings/payments", labelKey: "admin.nav.payments", adminOnly: true },
      { href: "/admin/settings/notifications", labelKey: "notifications.ui.nav", adminOnly: true },
    ],
  },
  {
    labelKey: "admin.group.team",
    items: [
      { href: "/admin/users", labelKey: "admin.nav.users", adminOnly: true },
      { href: "/admin/activity", labelKey: "admin.nav.activity", adminOnly: true },
    ],
  },
];

export function getVisibleNavGroups(access: AdminAccess): AdminNavGroupMeta[] {
  return ADMIN_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((i) => allowed(access, i)),
  })).filter((group) => group.items.length > 0);
}

/** Where to send a member who can't open the dashboard; null when nothing is allowed. */
export function firstAllowedHref(access: AdminAccess): string | null {
  for (const group of getVisibleNavGroups(access)) {
    const item = group.items.find((i) => i.href !== "/admin");
    if (item) return item.href;
  }
  return null;
}

export interface AdminCrumb {
  label: string;
  href?: string;
}

const SECTION_MAP: Record<string, { group: string; groupHref?: string; label: string; baseHref: string }> = {
  reports: { group: "Overview", groupHref: "/admin", label: "Reports", baseHref: "/admin/reports" },
  orders: { group: "Sales", groupHref: "/admin/orders", label: "Orders", baseHref: "/admin/orders" },
  customers: { group: "Sales", groupHref: "/admin/customers", label: "Customers", baseHref: "/admin/customers" },
  blacklist: { group: "Sales", groupHref: "/admin/orders", label: "Blacklist", baseHref: "/admin/blacklist" },
  products: { group: "Catalog", groupHref: "/admin/products", label: "Products", baseHref: "/admin/products" },
  categories: { group: "Catalog", groupHref: "/admin/products", label: "Categories", baseHref: "/admin/categories" },
  brands: { group: "Catalog", groupHref: "/admin/products", label: "Brands", baseHref: "/admin/brands" },
  attributes: { group: "Catalog", groupHref: "/admin/products", label: "Sizes & colours", baseHref: "/admin/attributes" },
  // Size guides are a tab of Sizes & colours; their add/edit pages crumb back there.
  "size-guides": { group: "Catalog", groupHref: "/admin/products", label: "Sizes & colours", baseHref: "/admin/attributes?tab=size-guides" },
  tags: { group: "Catalog", groupHref: "/admin/products", label: "Tags", baseHref: "/admin/tags" },
  inventory: { group: "Catalog", groupHref: "/admin/inventory", label: "Low stock", baseHref: "/admin/inventory" },
  coupons: { group: "Marketing", groupHref: "/admin/coupons", label: "Coupons", baseHref: "/admin/coupons" },
  // Banners live inside Home sections (the slider card); their add/edit pages crumb back there.
  banners: { group: "Marketing", groupHref: "/admin/home-sections", label: "Home sections", baseHref: "/admin/home-sections" },
  "home-sections": { group: "Marketing", groupHref: "/admin/home-sections", label: "Home sections", baseHref: "/admin/home-sections" },
  reviews: { group: "Marketing", groupHref: "/admin/reviews", label: "Reviews", baseHref: "/admin/reviews" },
  pages: { group: "Content", groupHref: "/admin/pages", label: "Pages", baseHref: "/admin/pages" },
  faqs: { group: "Content", groupHref: "/admin/faqs", label: "FAQs", baseHref: "/admin/faqs" },
  messages: { group: "Content", groupHref: "/admin/messages", label: "Messages", baseHref: "/admin/messages" },
  users: { group: "Team", groupHref: "/admin/users", label: "Team", baseHref: "/admin/users" },
  activity: { group: "Team", groupHref: "/admin/activity", label: "Activity log", baseHref: "/admin/activity" },
  profile: { group: "My profile", label: "My profile", baseHref: "/admin/profile" },
};

const SETTINGS_TAB_MAP: Record<string, string> = {
  store: "Store",
  delivery: "Delivery",
  payments: "Payments",
  notifications: "Notifications",
  coupons: "Coupons",
};

/** Pure route-to-breadcrumb resolver for the sticky admin header. */
export function resolveAdminBreadcrumbs(pathname: string): AdminCrumb[] {
  const clean = pathname.split("?")[0]?.replace(/\/+$/, "") || "/admin";
  if (clean === "/admin") {
    return [{ label: "Overview", href: "/admin" }, { label: "Dashboard" }];
  }
  const parts = clean.replace(/^\/admin\/?/, "").split("/").filter(Boolean);
  const [section, sub, tail] = parts;

  if (!section) {
    return [{ label: "Overview", href: "/admin" }, { label: "Dashboard" }];
  }

  if (section === "settings") {
    const tabLabel = (sub && SETTINGS_TAB_MAP[sub]) ?? "Store";
    if (sub === "notifications" && tail) {
      return [
        { label: "Settings", href: "/admin/settings/store" },
        { label: tabLabel, href: "/admin/settings/notifications" },
        { label: tail === "whatsapp" ? "WhatsApp" : "Edit message" },
      ];
    }
    if (sub === "delivery" && tail === "zones") {
      const zoneId = parts[3];
      return [
        { label: "Settings", href: "/admin/settings/store" },
        { label: tabLabel, href: "/admin/settings/delivery" },
        { label: zoneId === "new" ? "Add zone" : "Edit zone" },
      ];
    }
    return [{ label: "Settings", href: "/admin/settings/store" }, { label: tabLabel }];
  }

  if (section === "orders") {
    const base: AdminCrumb[] = [
      { label: "Sales", href: "/admin/orders" },
      { label: "Orders", href: sub ? "/admin/orders" : undefined },
    ];
    if (!sub) return base;
    if (sub === "pending") {
      return [...base, { label: "Pending confirmation" }];
    }
    if (tail === "edit") {
      return [...base, { label: `#${sub}`, href: `/admin/orders/${sub}` }, { label: "Edit" }];
    }
    if (tail === "refund") {
      return [...base, { label: `#${sub}`, href: `/admin/orders/${sub}` }, { label: "Refund" }];
    }
    return [...base, { label: `#${sub}` }];
  }

  if (section === "returns") {
    const base: AdminCrumb[] = [
      { label: "Sales", href: "/admin/orders" },
      { label: "Returns", href: sub ? "/admin/returns" : undefined },
    ];
    if (!sub) return base;
    if (tail === "replacement") {
      return [...base, { label: `#R${sub}`, href: `/admin/returns/${sub}` }, { label: "Create replacement order" }];
    }
    return [...base, { label: `#R${sub}` }];
  }

  const meta = SECTION_MAP[section];
  if (!meta) {
    return [{ label: "Admin", href: "/admin" }, { label: section }];
  }

  // "Team / Edit", not "Team / Team / Edit" (Stitch Team screens).
  const lead: AdminCrumb[] = meta.group === meta.label ? [] : [{ label: meta.group, href: meta.groupHref }];
  if (!sub) {
    return [...lead, { label: meta.label }];
  }

  if (section === "products" && sub === "import") {
    return [
      { label: meta.group, href: meta.groupHref },
      { label: meta.label, href: meta.baseHref },
      { label: "Import" },
    ];
  }

  if (sub === "new") {
    return [
      ...lead,
      { label: meta.label, href: meta.baseHref },
      { label: section === "products" ? "Add product" : "New" },
    ];
  }

  return [
    ...lead,
    { label: meta.label, href: meta.baseHref },
    { label: section === "customers" ? `Customer #${sub}` : "Edit" },
  ];
}

export interface AdminCommandRoute {
  href: string;
  label: string;
  group: string;
  keywords: string;
  adminOnly?: boolean;
  anyOf?: readonly Permission[];
}

const ALL_COMMAND_ROUTES: AdminCommandRoute[] = [
  { href: "/admin", label: "Dashboard", group: "Overview", keywords: "overview home kpi", anyOf: ["dashboard.view"] },
  { href: "/admin/reports", label: "Reports", group: "Overview", keywords: "reports sales top products city payment export csv excel", adminOnly: true },
  { href: "/admin/orders", label: "Orders", group: "Sales", keywords: "orders sales shipments", anyOf: ["orders.view"] },
  { href: "/admin/orders/pending", label: "Pending confirmation", group: "Sales", keywords: "pending queue call whatsapp confirm", anyOf: ["orders.view"] },
  { href: "/admin/returns", label: "Returns", group: "Sales", keywords: "returns exchanges refunds", anyOf: ["returns.manage", "returns.refund"] },
  { href: "/admin/customers", label: "Customers", group: "Sales", keywords: "customers crm buyers", anyOf: ["customers.view", "customers.edit"] },
  { href: "/admin/blacklist", label: "Blacklist", group: "Sales", keywords: "blacklist cod phone block", anyOf: ["blacklist.add", "blacklist.remove"] },
  { href: "/admin/products", label: "Products", group: "Catalog", keywords: "products catalog sku", anyOf: ["catalog.products"] },
  { href: "/admin/products/new", label: "Add product", group: "Catalog", keywords: "new product create", anyOf: ["catalog.products"] },
  { href: "/admin/products/import", label: "Import products", group: "Catalog", keywords: "import export csv bulk upload products", anyOf: ["catalog.import"] },
  { href: "/admin/categories", label: "Categories", group: "Catalog", keywords: "categories taxonomy", anyOf: ["catalog.taxonomy"] },
  { href: "/admin/brands", label: "Brands", group: "Catalog", keywords: "brands", anyOf: ["catalog.taxonomy"] },
  { href: "/admin/attributes", label: "Sizes & colours", group: "Catalog", keywords: "sizes colours attributes", anyOf: ["catalog.attributes"] },
  { href: "/admin/attributes?tab=size-guides", label: "Size guides", group: "Catalog", keywords: "size guide chart measurements fit", anyOf: ["catalog.attributes"] },
  { href: "/admin/tags", label: "Tags", group: "Catalog", keywords: "tags", anyOf: ["catalog.attributes"] },
  { href: "/admin/inventory", label: "Low stock", group: "Catalog", keywords: "low stock inventory", anyOf: ["inventory.view", "inventory.adjust"] },
  { href: "/admin/coupons", label: "Coupons", group: "Marketing", keywords: "coupons promo discount", anyOf: ["marketing.coupons"] },
  { href: "/admin/coupons/new", label: "Add coupon", group: "Marketing", keywords: "new coupon create", anyOf: ["marketing.coupons"] },
  { href: "/admin/banners/new", label: "Add banner", group: "Marketing", keywords: "banners hero slider new", anyOf: ["marketing.storefront"] },
  { href: "/admin/home-sections", label: "Home sections", group: "Marketing", keywords: "home sections storefront banners hero slider featured", anyOf: ["marketing.storefront"] },
  { href: "/admin/reviews", label: "Reviews", group: "Marketing", keywords: "reviews ratings stars approve moderate", anyOf: ["marketing.reviews"] },
  { href: "/admin/pages", label: "Pages", group: "Content", keywords: "pages policies", anyOf: ["content.pages"] },
  { href: "/admin/faqs", label: "FAQs", group: "Content", keywords: "faqs help", anyOf: ["content.pages"] },
  { href: "/admin/messages", label: "Messages", group: "Content", keywords: "messages inbox contact", anyOf: ["content.messages"] },
  { href: "/admin/settings/store", label: "Store settings", group: "Settings", keywords: "settings store name", adminOnly: true },
  { href: "/admin/settings/delivery", label: "Delivery & cities", group: "Settings", keywords: "settings delivery cities shipping zones", adminOnly: true },
  { href: "/admin/settings/payments", label: "Payment settings", group: "Settings", keywords: "settings payments cod jazzcash easypaisa", adminOnly: true },
  { href: "/admin/settings/notifications", label: "Notifications", group: "Settings", keywords: "settings notifications whatsapp email messages templates", adminOnly: true },
  { href: "/admin/settings/notifications/whatsapp", label: "Connect WhatsApp", group: "Settings", keywords: "whatsapp cloud api meta token templates otp", adminOnly: true },
  { href: "/admin/users", label: "Team", group: "Team", keywords: "team staff users", adminOnly: true },
  { href: "/admin/activity", label: "Activity log", group: "Team", keywords: "activity audit log", adminOnly: true },
  { href: "/admin/profile", label: "My profile", group: "Account", keywords: "my profile account password email name sign in" },
];

export function getAdminCommandRoutes(access: AdminAccess): AdminCommandRoute[] {
  return ALL_COMMAND_ROUTES.filter((route) => allowed(access, route));
}
