import type { AdminCustomerRow, AdminCustomerSegment } from "@/shared/admin-customers";

export type CustomerStatusKind = "banned" | "cod_blocked" | "active";

export const CUSTOMER_COPY = {
  viewProfile: "View profile",
  actionsCol: "Actions",
  segmentFilterLabel: "Filter customers by segment",
  pagesLabel: "Customer pages",
  noPhone: "No mobile number",
  noPhoneCodHint: "Customer has no +92 mobile number on file; COD blocking requires a mobile number.",
  codReasonLabel: "COD block reason (optional)",
  codReasonPlaceholder: "e.g. Refused 2 COD parcels",
  banReasonPlaceholder: "e.g. Abusive returns or policy violation",
  banHint: "Blocks sign-in and prevents placing new orders on this account.",
  noAddresses: "No saved addresses on file.",
  defaultAddress: "Default",
  codRestrictedAddress: "COD unavailable",
  noOrders: "No orders placed yet.",
  viewAllOrders: "View all orders",
  orderCol: "Order",
  dateCol: "Date",
  paymentCol: "Payment",
  statusCol: "Status",
  totalCol: "Total",
  itemsCount: "{count} item(s)",
  joinedPrefix: "Joined",
  verifiedVia: "Verified via WhatsApp",
  addressOne: "1 address on file",
  addressMany: "{count} addresses on file",
  codShort: "COD",
  countSummary: "{count} customer(s)",
  countOne: "1 customer",
} as const;

export function getCustomerInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function getCustomerStatus(customer: Pick<AdminCustomerRow, "banned" | "codBlocked">): CustomerStatusKind {
  if (customer.banned) return "banned";
  if (customer.codBlocked) return "cod_blocked";
  return "active";
}

export function canToggleCodBlock(customer: Pick<AdminCustomerRow, "phoneNumber">): boolean {
  return Boolean(customer.phoneNumber && customer.phoneNumber.trim().length > 0);
}

export function buildCustomersListHref(params: {
  q?: string;
  segment?: AdminCustomerSegment;
  page?: number;
}): string {
  const sp = new URLSearchParams();
  if (params.q && params.q.trim().length > 0) sp.set("q", params.q.trim());
  if (params.segment && params.segment !== "all") sp.set("segment", params.segment);
  if (params.page && params.page > 1) sp.set("page", String(params.page));
  const qs = sp.toString();
  return `/admin/customers${qs ? `?${qs}` : ""}`;
}
