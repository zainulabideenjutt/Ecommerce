import type { MessageKey } from "@/i18n";

export type AdminRole = "admin" | "staff";

export interface AdminNavItemMeta {
  href: string;
  labelKey: MessageKey;
  adminOnly?: boolean;
  pendingBadge?: boolean;
  unreadBadge?: boolean;
}

export interface AdminNavGroupMeta {
  labelKey: MessageKey;
  items: AdminNavItemMeta[];
}

// Staff only see Overview (Dashboard), Sales (Orders, Returns, Blacklist), and Catalog (Low stock) (FR-A8.1).
export const ADMIN_NAV_GROUPS: AdminNavGroupMeta[] = [
  {
    labelKey: "admin.group.overview",
    items: [{ href: "/admin", labelKey: "admin.nav.dashboard" }],
  },
  {
    labelKey: "adminOrders.ui.nav.group",
    items: [
      { href: "/admin/orders", labelKey: "adminOrders.ui.nav.orders", pendingBadge: true },
      { href: "/admin/returns", labelKey: "returns.ui.nav" },
      { href: "/admin/customers", labelKey: "admin.nav.customers", adminOnly: true },
      { href: "/admin/blacklist", labelKey: "adminOrders.ui.nav.blacklist" },
    ],
  },
  {
    labelKey: "admin.group.catalog",
    items: [
      { href: "/admin/products", labelKey: "admin.nav.products", adminOnly: true },
      { href: "/admin/categories", labelKey: "admin.nav.categories", adminOnly: true },
      { href: "/admin/brands", labelKey: "admin.nav.brands", adminOnly: true },
      { href: "/admin/attributes", labelKey: "admin.nav.attributes", adminOnly: true },
      { href: "/admin/tags", labelKey: "admin.nav.tags", adminOnly: true },
      { href: "/admin/inventory", labelKey: "admin.nav.inventory" },
    ],
  },
  {
    labelKey: "admin.group.marketing",
    items: [
      { href: "/admin/coupons", labelKey: "admin.nav.coupons", adminOnly: true },
      { href: "/admin/banners", labelKey: "admin.nav.banners", adminOnly: true },
      { href: "/admin/home-sections", labelKey: "admin.nav.homeSections", adminOnly: true },
    ],
  },
  {
    labelKey: "content.ui.nav.group",
    items: [
      { href: "/admin/pages", labelKey: "content.ui.nav.pages", adminOnly: true },
      { href: "/admin/faqs", labelKey: "content.ui.nav.faqs", adminOnly: true },
      { href: "/admin/messages", labelKey: "content.ui.nav.messages", adminOnly: true, unreadBadge: true },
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

export function getVisibleNavGroups(role: AdminRole): AdminNavGroupMeta[] {
  return ADMIN_NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((i) => role === "admin" || !i.adminOnly),
  })).filter((group) => group.items.length > 0);
}

export interface AdminCrumb {
  label: string;
  href?: string;
}

const SECTION_MAP: Record<string, { group: string; groupHref?: string; label: string; baseHref: string }> = {
  orders: { group: "Sales", groupHref: "/admin/orders", label: "Orders", baseHref: "/admin/orders" },
  customers: { group: "Sales", groupHref: "/admin/customers", label: "Customers", baseHref: "/admin/customers" },
  blacklist: { group: "Sales", groupHref: "/admin/orders", label: "Blacklist", baseHref: "/admin/blacklist" },
  products: { group: "Catalog", groupHref: "/admin/products", label: "Products", baseHref: "/admin/products" },
  categories: { group: "Catalog", groupHref: "/admin/products", label: "Categories", baseHref: "/admin/categories" },
  brands: { group: "Catalog", groupHref: "/admin/products", label: "Brands", baseHref: "/admin/brands" },
  attributes: { group: "Catalog", groupHref: "/admin/products", label: "Sizes & colours", baseHref: "/admin/attributes" },
  tags: { group: "Catalog", groupHref: "/admin/products", label: "Tags", baseHref: "/admin/tags" },
  inventory: { group: "Catalog", groupHref: "/admin/inventory", label: "Low stock", baseHref: "/admin/inventory" },
  coupons: { group: "Marketing", groupHref: "/admin/coupons", label: "Coupons", baseHref: "/admin/coupons" },
  banners: { group: "Marketing", groupHref: "/admin/banners", label: "Banners", baseHref: "/admin/banners" },
  "home-sections": { group: "Marketing", groupHref: "/admin/home-sections", label: "Home sections", baseHref: "/admin/home-sections" },
  pages: { group: "Content", groupHref: "/admin/pages", label: "Pages", baseHref: "/admin/pages" },
  faqs: { group: "Content", groupHref: "/admin/faqs", label: "FAQs", baseHref: "/admin/faqs" },
  messages: { group: "Content", groupHref: "/admin/messages", label: "Messages", baseHref: "/admin/messages" },
  users: { group: "Team", groupHref: "/admin/users", label: "Team", baseHref: "/admin/users" },
  activity: { group: "Team", groupHref: "/admin/activity", label: "Activity log", baseHref: "/admin/activity" },
};

const SETTINGS_TAB_MAP: Record<string, string> = {
  store: "Store",
  delivery: "Delivery",
  payments: "Payments",
  notifications: "Notifications",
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
        { label: "Edit message" },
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

  if (!sub) {
    return [{ label: meta.group, href: meta.groupHref }, { label: meta.label }];
  }

  if (sub === "new") {
    return [
      { label: meta.group, href: meta.groupHref },
      { label: meta.label, href: meta.baseHref },
      { label: section === "products" ? "Add product" : "New" },
    ];
  }

  return [
    { label: meta.group, href: meta.groupHref },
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
}

const ALL_COMMAND_ROUTES: AdminCommandRoute[] = [
  { href: "/admin", label: "Dashboard", group: "Overview", keywords: "overview home kpi" },
  { href: "/admin/orders", label: "Orders", group: "Sales", keywords: "orders sales shipments" },
  { href: "/admin/orders/pending", label: "Pending confirmation", group: "Sales", keywords: "pending queue call whatsapp confirm" },
  { href: "/admin/returns", label: "Returns", group: "Sales", keywords: "returns exchanges refunds" },
  { href: "/admin/customers", label: "Customers", group: "Sales", keywords: "customers crm buyers", adminOnly: true },
  { href: "/admin/blacklist", label: "Blacklist", group: "Sales", keywords: "blacklist cod phone block" },
  { href: "/admin/products", label: "Products", group: "Catalog", keywords: "products catalog sku", adminOnly: true },
  { href: "/admin/products/new", label: "Add product", group: "Catalog", keywords: "new product create", adminOnly: true },
  { href: "/admin/categories", label: "Categories", group: "Catalog", keywords: "categories taxonomy", adminOnly: true },
  { href: "/admin/brands", label: "Brands", group: "Catalog", keywords: "brands", adminOnly: true },
  { href: "/admin/attributes", label: "Sizes & colours", group: "Catalog", keywords: "sizes colours attributes", adminOnly: true },
  { href: "/admin/tags", label: "Tags", group: "Catalog", keywords: "tags", adminOnly: true },
  { href: "/admin/inventory", label: "Low stock", group: "Catalog", keywords: "low stock inventory" },
  { href: "/admin/coupons", label: "Coupons", group: "Marketing", keywords: "coupons promo discount", adminOnly: true },
  { href: "/admin/coupons/new", label: "Add coupon", group: "Marketing", keywords: "new coupon create", adminOnly: true },
  { href: "/admin/banners", label: "Banners", group: "Marketing", keywords: "banners hero", adminOnly: true },
  { href: "/admin/home-sections", label: "Home sections", group: "Marketing", keywords: "home sections storefront", adminOnly: true },
  { href: "/admin/pages", label: "Pages", group: "Content", keywords: "pages policies", adminOnly: true },
  { href: "/admin/faqs", label: "FAQs", group: "Content", keywords: "faqs help", adminOnly: true },
  { href: "/admin/messages", label: "Messages", group: "Content", keywords: "messages inbox contact", adminOnly: true },
  { href: "/admin/settings/store", label: "Store settings", group: "Settings", keywords: "settings store name", adminOnly: true },
  { href: "/admin/settings/delivery", label: "Delivery & cities", group: "Settings", keywords: "settings delivery cities shipping", adminOnly: true },
  { href: "/admin/settings/payments", label: "Payment settings", group: "Settings", keywords: "settings payments cod jazzcash easypaisa", adminOnly: true },
  { href: "/admin/settings/notifications", label: "Notifications", group: "Settings", keywords: "settings notifications whatsapp email messages templates", adminOnly: true },
  { href: "/admin/users", label: "Team", group: "Team", keywords: "team staff users", adminOnly: true },
  { href: "/admin/activity", label: "Activity log", group: "Team", keywords: "activity audit log", adminOnly: true },
];

export function getAdminCommandRoutes(role: AdminRole): AdminCommandRoute[] {
  return ALL_COMMAND_ROUTES.filter((route) => role === "admin" || !route.adminOnly);
}
