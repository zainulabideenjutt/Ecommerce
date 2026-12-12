// Per-staff permissions (FR-A8.1, FR-A8.3). Admins always have every permission.
// Settings, reports, the team and the activity log are never grantable: admin only.

export const PERMISSION_GROUPS = [
  {
    id: "dashboard",
    label: "Dashboard",
    items: [
      { key: "dashboard.view", label: "View dashboard", hint: "Order cards and today's activity", default: true },
      { key: "dashboard.sales", label: "See sales figures", hint: "Revenue totals and the sales chart", default: false },
    ],
  },
  {
    id: "orders",
    label: "Orders",
    items: [
      { key: "orders.view", label: "View orders", hint: "Order list, order details and invoices", default: true },
      { key: "orders.status", label: "Confirm & change status", hint: "Confirm orders after calling and move them along", default: true },
      { key: "orders.edit", label: "Edit order items & address", hint: "Change items, quantities and the delivery address", default: true },
      { key: "orders.cancel", label: "Cancel orders", hint: "Cancel orders and put the stock back", default: true },
    ],
  },
  {
    id: "returns",
    label: "Returns & refunds",
    items: [
      { key: "returns.manage", label: "Manage returns & exchanges", hint: "Approve or reject requests, mark parcels received back", default: true },
      { key: "returns.refund", label: "Issue refunds", hint: "Record refunds for online payments", default: true },
    ],
  },
  {
    id: "blacklist",
    label: "Blacklist",
    items: [
      { key: "blacklist.add", label: "Add numbers", hint: "Block phone numbers from cash on delivery", default: true },
      { key: "blacklist.remove", label: "Remove numbers", hint: "Unblock numbers that were blacklisted", default: false },
    ],
  },
  {
    id: "inventory",
    label: "Inventory",
    items: [
      { key: "inventory.view", label: "View low stock", hint: "See low-stock items and stock counts", default: true },
      { key: "inventory.adjust", label: "Adjust stock", hint: "Change stock quantities by hand", default: false },
    ],
  },
  {
    id: "catalog",
    label: "Catalog",
    items: [
      { key: "catalog.products", label: "Manage products", hint: "Add, edit, publish and delete products", default: false },
      { key: "catalog.taxonomy", label: "Categories & brands", hint: "Organise categories and brands", default: false },
      { key: "catalog.attributes", label: "Sizes, colours & tags", hint: "Manage variant options, size guides and product tags", default: false },
      { key: "catalog.import", label: "Import / export CSV", hint: "Bulk upload or download products", default: false },
    ],
  },
  {
    id: "customers",
    label: "Customers",
    items: [
      { key: "customers.view", label: "View customers", hint: "Customer profiles and their orders", default: false },
      { key: "customers.edit", label: "Edit & block customers", hint: "Update notes or block accounts", default: false },
    ],
  },
  {
    id: "marketing",
    label: "Marketing",
    items: [
      { key: "marketing.coupons", label: "Coupons", hint: "Create and manage discount codes", default: false },
      { key: "marketing.storefront", label: "Banners & home sections", hint: "Edit home page banners and featured rows", default: false },
      { key: "marketing.reviews", label: "Product reviews", hint: "Approve, hide or delete customer reviews", default: false },
    ],
  },
  {
    id: "content",
    label: "Content",
    items: [
      { key: "content.pages", label: "Pages & FAQs", hint: "Edit policy pages and FAQs", default: false },
      { key: "content.messages", label: "Contact messages", hint: "Read messages from the contact form", default: false },
    ],
  },
] as const;

type Group = (typeof PERMISSION_GROUPS)[number];
export type Permission = Group["items"][number]["key"];

export const ALL_PERMISSIONS: readonly Permission[] = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key));

export const DEFAULT_STAFF_PERMISSIONS: readonly Permission[] = PERMISSION_GROUPS.flatMap((g) =>
  g.items.filter((i) => i.default).map((i) => i.key),
);

export const ADMIN_ONLY_AREAS = ["Settings", "Reports", "Team", "Activity log"] as const;

export function isPermission(value: string): value is Permission {
  return (ALL_PERMISSIONS as readonly string[]).includes(value);
}

/** Keeps only known permissions, de-duplicated and in catalog order. */
export function normalizePermissions(values: readonly string[]): Permission[] {
  const set = new Set(values);
  return ALL_PERMISSIONS.filter((p) => set.has(p));
}

export function isDefaultPermissionSet(values: readonly string[]): boolean {
  const normalized = normalizePermissions(values);
  return (
    normalized.length === DEFAULT_STAFF_PERMISSIONS.length &&
    normalized.every((p, i) => p === DEFAULT_STAFF_PERMISSIONS[i])
  );
}

/** Section labels a staff member has at least one permission in, for the Team list. */
export function permissionSections(values: readonly string[]): string[] {
  const set = new Set(values);
  return PERMISSION_GROUPS.filter((g) => g.items.some((i) => set.has(i.key))).map((g) => g.label);
}

export interface PermissionHolder {
  role: string;
  permissions: readonly string[];
}

/** True when the member may do this. Admins can do everything. */
export function can(holder: PermissionHolder, ...anyOf: Permission[]): boolean {
  if (holder.role === "admin") return true;
  return anyOf.some((p) => holder.permissions.includes(p));
}
