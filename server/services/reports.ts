import { and, desc, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { paisaToRupees } from "@/shared/money";
import {
  periodLabel,
  REPORT_LABELS,
  REPORT_MAX_DAYS,
  type CityReport,
  type PaymentMethodReport,
  type Report,
  type ReportGroupBy,
  type ReportKind,
  type ReportRange,
  type SalesReport,
  type SalesRow,
  type TopProductsReport,
} from "@/shared/reports";
import { PAYMENT_METHODS } from "@/shared/settings";
import type { DB } from "../db/client";
import { orderItems, orders, products } from "../db/schema";
import { validationError } from "../lib/errors";
import { toCsv, type Cell } from "../lib/csv";
import { toXlsx } from "../lib/xlsx";
import { karachiDay, karachiDayStart } from "./dashboard";
import { paymentMethodLabel } from "./orders";
import { isSale, keptSubtotal, netSales as netSalesOf, soldQty } from "./sales";

// Reports (FR-A7.1): sales by day/month, top products, sales by city and by payment method,
// with CSV and Excel export. Uses the dashboard's rules: Asia/Karachi days, and sales are the money
// kept after cancellations, returns and refunds (./sales). Admin only (FR-A8.1, checked in the route).

const DAY_MS = 86_400_000;
const KARACHI_OFFSET_MS = 5 * 3_600_000;
const TOP_PRODUCTS_LIMIT = 50;

/** Resolves the requested days; the default is the last 30 days ending today. */
export function resolveRange(input: { from?: string; to?: string }, now = Date.now()): ReportRange {
  const to = input.to ?? karachiDay(now);
  const from = input.from ?? karachiDay(karachiDayStart(to) - 29 * DAY_MS);
  const valid = (d: string) => !Number.isNaN(karachiDayStart(d)) && karachiDay(karachiDayStart(d)) === d;
  if (!valid(from)) throw validationError({ from: ["Enter a real date."] });
  if (!valid(to)) throw validationError({ to: ["Enter a real date."] });
  if (from > to) throw validationError({ from: ["The start date must be before the end date."] });
  if ((karachiDayStart(to) - karachiDayStart(from)) / DAY_MS + 1 > REPORT_MAX_DAYS) {
    throw validationError({ from: ["Choose a range of 5 years or less."] });
  }
  return { from, to };
}

/** Orders that count as sales, placed within the range (Karachi days, inclusive). */
function saleOrdersIn(range: ReportRange) {
  return and(
    gte(orders.createdAt, karachiDayStart(range.from)),
    lt(orders.createdAt, karachiDayStart(range.to) + DAY_MS),
    isSale,
  );
}

const share = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 1000) / 10 : 0);

/** Every period label between the two days, so days without orders still show as zero. */
function periods(range: ReportRange, groupBy: ReportGroupBy): string[] {
  const out: string[] = [];
  for (let t = karachiDayStart(range.from); t <= karachiDayStart(range.to); t += DAY_MS) {
    const d = karachiDay(t);
    const p = groupBy === "month" ? d.slice(0, 7) : d;
    if (out[out.length - 1] !== p) out.push(p);
  }
  return out;
}

export function salesReport(db: DB, range: ReportRange, groupBy: ReportGroupBy): SalesReport {
  const len = groupBy === "month" ? 7 : 10;
  const period = sql<string>`substr(strftime('%Y-%m-%d', (${orders.createdAt} + ${KARACHI_OFFSET_MS}) / 1000, 'unixepoch'), 1, ${len})`;
  const rows = db
    .select({
      period,
      orders: sql<number>`count(*)`.mapWith(Number),
      items: sql<number>`coalesce(sum((select sum(${soldQty}) from order_items where order_items.order_id = orders.id)), 0)`.mapWith(Number),
      subtotal: sql<number>`coalesce(sum(${keptSubtotal}), 0)`.mapWith(Number),
      discounts: sql<number>`coalesce(sum(${orders.discountTotal}), 0)`.mapWith(Number),
      delivery: sql<number>`coalesce(sum(${orders.deliveryFee}), 0)`.mapWith(Number),
      netSales: sql<number>`coalesce(sum(${netSalesOf}), 0)`.mapWith(Number),
    })
    .from(orders)
    .where(saleOrdersIn(range))
    .groupBy(period)
    .all();
  const byPeriod = new Map(rows.map((r) => [r.period, r]));
  const empty = { orders: 0, items: 0, subtotal: 0, discounts: 0, delivery: 0, netSales: 0 };
  // Newest first, like the table in the design; the chart sorts its own copy.
  const filled: SalesRow[] = periods(range, groupBy)
    .reverse()
    .map((p) => {
      const { period: _p, ...r } = byPeriod.get(p) ?? { period: p, ...empty };
      return { period: p, ...r };
    });
  const totals = filled.reduce(
    (t, r) => ({
      orders: t.orders + r.orders,
      items: t.items + r.items,
      subtotal: t.subtotal + r.subtotal,
      discounts: t.discounts + r.discounts,
      delivery: t.delivery + r.delivery,
      netSales: t.netSales + r.netSales,
    }),
    empty,
  );
  return {
    kind: "sales",
    range,
    groupBy,
    rows: filled,
    totals: { ...totals, averageOrder: totals.orders ? Math.round(totals.netSales / totals.orders) : 0 },
  };
}

export function topProductsReport(db: DB, range: ReportRange, limit = TOP_PRODUCTS_LIMIT): TopProductsReport {
  // Order lines keep a snapshot of the name and SKU; group by product so renamed or
  // deleted products still add up. Lines without a product id group by their SKU.
  const key = sql<string>`coalesce('p' || ${orderItems.productId}, 's' || ${orderItems.sku})`;
  const units = sql<number>`sum(${soldQty})`.mapWith(Number);
  const revenue = sql<number>`sum(${orderItems.unitPrice} * ${soldQty})`.mapWith(Number);
  const rows = db
    .select({
      key,
      productId: sql<number | null>`max(${orderItems.productId})`,
      // The newest name the product sold under.
      name: sql<string>`(select oi2.product_name from ${orderItems} oi2 join ${orders} o2 on o2.id = oi2.order_id where coalesce('p' || oi2.product_id, 's' || oi2.sku) = ${key} order by o2.created_at desc, oi2.id desc limit 1)`,
      imageKey: sql<string | null>`(select oi4.image_key from ${orderItems} oi4 join ${orders} o4 on o4.id = oi4.order_id where coalesce('p' || oi4.product_id, 's' || oi4.sku) = ${key} and oi4.image_key is not null order by o4.created_at desc, oi4.id desc limit 1)`,
      // The SKU with the most units.
      sku: sql<string>`(select oi3.sku from ${orderItems} oi3 where coalesce('p' || oi3.product_id, 's' || oi3.sku) = ${key} group by oi3.sku order by sum(oi3.qty) desc, oi3.sku limit 1)`,
      units,
      revenue,
    })
    .from(orderItems)
    .innerJoin(orders, sql`${orders.id} = ${orderItems.orderId}`)
    .where(and(saleOrdersIn(range), sql`${soldQty} > 0`))
    .groupBy(key)
    .orderBy(desc(revenue), desc(units))
    .all();
  const totals = rows.reduce((t, r) => ({ units: t.units + r.units, revenue: t.revenue + r.revenue }), { units: 0, revenue: 0 });
  const top = rows.slice(0, limit);
  // Sales of deleted products still count; the table just can't link to them.
  const ids = top.flatMap((r) => (r.productId === null ? [] : [Number(r.productId)]));
  const live = new Set(
    ids.length
      ? db.select({ id: products.id }).from(products).where(and(inArray(products.id, ids), isNull(products.deletedAt))).all().map((p) => p.id)
      : [],
  );
  return {
    kind: "top-products",
    range,
    rows: top.map((r, i) => ({
      rank: i + 1,
      productId: r.productId === null ? null : Number(r.productId),
      deleted: r.productId !== null && !live.has(Number(r.productId)),
      name: r.name,
      sku: r.sku,
      imageKey: r.imageKey,
      units: r.units,
      revenue: r.revenue,
      share: share(r.revenue, totals.revenue),
    })),
    totals,
  };
}

export function cityReport(db: DB, range: ReportRange): CityReport {
  const netSales = sql<number>`sum(${netSalesOf})`.mapWith(Number);
  const rows = db
    .select({
      city: orders.cityName,
      province: orders.province,
      orders: sql<number>`count(*)`.mapWith(Number),
      netSales,
    })
    .from(orders)
    .where(saleOrdersIn(range))
    .groupBy(orders.cityName, orders.province)
    .orderBy(desc(netSales), orders.cityName)
    .all();
  const totals = rows.reduce((t, r) => ({ orders: t.orders + r.orders, netSales: t.netSales + r.netSales }), { orders: 0, netSales: 0 });
  return { kind: "by-city", range, rows: rows.map((r) => ({ ...r, share: share(r.netSales, totals.netSales) })), totals };
}

export function paymentMethodReport(db: DB, range: ReportRange): PaymentMethodReport {
  const rows = db
    .select({
      method: orders.paymentMethod,
      orders: sql<number>`count(*)`.mapWith(Number),
      netSales: sql<number>`sum(${netSalesOf})`.mapWith(Number),
    })
    .from(orders)
    .where(saleOrdersIn(range))
    .groupBy(orders.paymentMethod)
    .all();
  const byMethod = new Map(rows.map((r) => [r.method, r]));
  const totals = rows.reduce((t, r) => ({ orders: t.orders + r.orders, netSales: t.netSales + r.netSales }), { orders: 0, netSales: 0 });
  // Every method is listed (D8), so a method with no orders shows as zero.
  const all = PAYMENT_METHODS.map((method) => {
    const r = byMethod.get(method);
    return { method, orders: r?.orders ?? 0, netSales: r?.netSales ?? 0, share: share(r?.netSales ?? 0, totals.netSales) };
  }).sort((a, b) => b.netSales - a.netSales || b.orders - a.orders);
  return { kind: "by-payment-method", range, rows: all, totals };
}

export function getReport(db: DB, kind: ReportKind, range: ReportRange, groupBy: ReportGroupBy = "day"): Report {
  switch (kind) {
    case "sales":
      return salesReport(db, range, groupBy);
    case "top-products":
      return topProductsReport(db, range);
    case "by-city":
      return cityReport(db, range);
    case "by-payment-method":
      return paymentMethodReport(db, range);
  }
}

// ── Export ──────────────────────────────────────────────────────────────────

const rupees = (paisa: number) => paisaToRupees(paisa);

/** The report as a table: header row, data rows and a total row. Money in rupees. */
export function reportTable(report: Report): { columns: string[]; rows: (string | number)[][]; widths: number[] } {
  switch (report.kind) {
    case "sales": {
      const t = report.totals;
      return {
        columns: [report.groupBy === "month" ? "Month" : "Date", "Orders", "Items", "Subtotal (Rs.)", "Discounts (Rs.)", "Delivery (Rs.)", "Net sales (Rs.)"],
        rows: [
          ...report.rows.map((r) => [periodLabel(r.period), r.orders, r.items, rupees(r.subtotal), rupees(r.discounts), rupees(r.delivery), rupees(r.netSales)]),
          ["Total", t.orders, t.items, rupees(t.subtotal), rupees(t.discounts), rupees(t.delivery), rupees(t.netSales)],
        ],
        widths: [14, 9, 9, 15, 15, 15, 16],
      };
    }
    case "top-products":
      return {
        columns: ["Rank", "Product", "SKU", "Units sold", "Revenue (Rs.)", "Share (%)"],
        rows: [
          ...report.rows.map((r) => [r.rank, r.name, r.sku, r.units, rupees(r.revenue), r.share]),
          ["Total", "", "", report.totals.units, rupees(report.totals.revenue), report.totals.revenue ? 100 : 0],
        ],
        widths: [6, 40, 18, 11, 15, 10],
      };
    case "by-city":
      return {
        columns: ["City", "Province", "Orders", "Net sales (Rs.)", "Share (%)"],
        rows: [
          ...report.rows.map((r) => [r.city, r.province, r.orders, rupees(r.netSales), r.share]),
          ["Total", "", report.totals.orders, rupees(report.totals.netSales), report.totals.netSales ? 100 : 0],
        ],
        widths: [20, 18, 9, 16, 10],
      };
    case "by-payment-method":
      return {
        columns: ["Payment method", "Orders", "Net sales (Rs.)", "Share (%)"],
        rows: [
          ...report.rows.map((r) => [paymentMethodLabel(r.method), r.orders, rupees(r.netSales), r.share]),
          ["Total", report.totals.orders, rupees(report.totals.netSales), report.totals.netSales ? 100 : 0],
        ],
        widths: [22, 9, 16, 10],
      };
  }
}

export interface ReportFile {
  filename: string;
  contentType: string;
  body: Uint8Array | string;
}

/** CSV or Excel file of a report, e.g. "zain-wear-sales-2026-11-06-to-2026-12-05.xlsx". */
export function exportReport(report: Report, format: "csv" | "xlsx"): ReportFile {
  const { columns, rows, widths } = reportTable(report);
  const base = `sales-report-${report.kind}-${report.range.from}-to-${report.range.to}`;
  if (format === "csv") {
    return { filename: `${base}.csv`, contentType: "text/csv; charset=utf-8", body: toCsv([columns, ...(rows as Cell[][])]) };
  }
  return {
    filename: `${base}.xlsx`,
    contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    body: toXlsx({ name: REPORT_LABELS[report.kind], rows: [columns, ...rows], widths }),
  };
}

