import { z } from "zod";
import type { PaymentMethod } from "./settings";

// Admin reports (FR-A7.1). Days are Asia/Karachi calendar days ("YYYY-MM-DD"), both ends
// inclusive. Money is integer paisa. Sales are the money kept: cancelled orders don't
// count, and returned or refunded amounts are taken off (server/services/sales.ts).

export const REPORT_KINDS = ["sales", "top-products", "by-city", "by-payment-method"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

export const REPORT_FORMATS = ["json", "csv", "xlsx"] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

export const REPORT_GROUP_BY = ["day", "month"] as const;
export type ReportGroupBy = (typeof REPORT_GROUP_BY)[number];

/** Longest range one report may cover (about 5 years). */
export const REPORT_MAX_DAYS = 1830;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31");

export const reportQuerySchema = z
  .object({
    from: day.optional(),
    to: day.optional(),
    groupBy: z.enum(REPORT_GROUP_BY).default("day"),
    format: z.enum(REPORT_FORMATS).default("json"),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, { message: "The start date must be before the end date.", path: ["from"] });
export type ReportQuery = z.input<typeof reportQuerySchema>;

export interface ReportRange {
  from: string;
  to: string;
}

export interface SalesRow {
  /** "YYYY-MM-DD" or "YYYY-MM". */
  period: string;
  orders: number;
  items: number;
  subtotal: number;
  discounts: number;
  delivery: number;
  netSales: number;
}

export interface SalesReport {
  kind: "sales";
  range: ReportRange;
  groupBy: ReportGroupBy;
  rows: SalesRow[];
  totals: Omit<SalesRow, "period"> & { averageOrder: number };
}

export interface TopProductRow {
  rank: number;
  productId: number | null;
  /** The product was deleted after it sold: no admin page to link to. */
  deleted: boolean;
  name: string;
  /** SKU of the best-selling variant, for finding the product quickly. */
  sku: string;
  /** Photo saved on the newest order line (storage key), if any. */
  imageKey: string | null;
  units: number;
  revenue: number;
  /** Share of all product revenue in the range, 0–100 with one decimal. */
  share: number;
}

export interface TopProductsReport {
  kind: "top-products";
  range: ReportRange;
  rows: TopProductRow[];
  totals: { units: number; revenue: number };
}

export interface CityRow {
  city: string;
  province: string;
  orders: number;
  netSales: number;
  share: number;
}

export interface CityReport {
  kind: "by-city";
  range: ReportRange;
  rows: CityRow[];
  totals: { orders: number; netSales: number };
}

export interface PaymentMethodRow {
  method: PaymentMethod;
  orders: number;
  netSales: number;
  share: number;
}

export interface PaymentMethodReport {
  kind: "by-payment-method";
  range: ReportRange;
  rows: PaymentMethodRow[];
  totals: { orders: number; netSales: number };
}

export type Report = SalesReport | TopProductsReport | CityReport | PaymentMethodReport;

export const REPORT_LABELS: Record<ReportKind, string> = {
  sales: "Sales",
  "top-products": "Top products",
  "by-city": "By city",
  "by-payment-method": "By payment method",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-05" → "05 Dec 2026"; "2026-12" → "Dec 2026". */
export function periodLabel(period: string): string {
  const [y, m, d] = period.split("-");
  const month = MONTHS[Number(m) - 1] ?? m;
  return d ? `${d} ${month} ${y}` : `${month} ${y}`;
}

/** "2026-12-05" → "5 Dec"; "2026-12" → "Dec 26" (chart axis). */
export function shortPeriodLabel(period: string): string {
  const [y, m, d] = period.split("-");
  const month = MONTHS[Number(m) - 1] ?? m;
  return d ? `${Number(d)} ${month}` : `${month} ${y?.slice(2)}`;
}
