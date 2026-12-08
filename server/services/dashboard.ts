import { can, type PermissionHolder } from "@/shared/permissions";
import { count, gte, sql } from "drizzle-orm";
import { adminOrderListQuerySchema } from "@/shared/admin-orders";
import type { DashboardResult } from "@/shared/content";
import type { OrderStatus } from "@/shared/orders";
import type { DB } from "../db/client";
import { orders } from "../db/schema";
import { listAdminOrders, pendingOrderCount } from "./admin-orders";
import { listLowStock } from "./stock";

// Admin dashboard (FR-A1.1, FR-A1.2). Days are Asia/Karachi calendar days (UTC+5, no DST).
// Sales never reach Staff (FR-A8.1).

const KARACHI_OFFSET_MS = 5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Orders that don't count as sales. */
export const NON_SALE_STATUSES: readonly OrderStatus[] = ["cancelled", "returned", "refunded"];

/** "YYYY-MM-DD" of a unix ms time in Asia/Karachi. */
export function karachiDay(ms: number): string {
  return new Date(ms + KARACHI_OFFSET_MS).toISOString().slice(0, 10);
}

/** Unix ms of midnight Asia/Karachi at the start of a "YYYY-MM-DD" day. */
export function karachiDayStart(day: string): number {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d) - KARACHI_OFFSET_MS;
}

/** The last `n` Karachi days ending today, oldest first. */
export function lastDays(now: number, n = 30): string[] {
  const today = karachiDayStart(karachiDay(now));
  return Array.from({ length: n }, (_, i) => karachiDay(today - (n - 1 - i) * DAY_MS));
}

export function getDashboard(db: DB, staff: PermissionHolder, now = Date.now()): DashboardResult {
  // FR-A8.3: sales figures only for admins and staff with "See sales figures".
  const isAdmin = can(staff, "dashboard.sales");
  const days = lastDays(now, 30);
  const today = days[days.length - 1]!;
  const month = today.slice(0, 7);
  const from = Math.min(karachiDayStart(days[0]!), karachiDayStart(`${month}-01`));

  const nonSale = sql.join(NON_SALE_STATUSES.map((s) => sql`${s}`), sql`, `);
  const dayExpr = sql<string>`strftime('%Y-%m-%d', (${orders.createdAt} + ${KARACHI_OFFSET_MS}) / 1000, 'unixepoch')`;
  const rows = db
    .select({
      day: dayExpr,
      orders: count(),
      sales: sql<number>`coalesce(sum(case when ${orders.status} in (${nonSale}) then 0 else ${orders.grandTotal} end), 0)`.mapWith(Number),
    })
    .from(orders)
    .where(gte(orders.createdAt, from))
    .groupBy(dayExpr)
    .all();
  const byDay = new Map(rows.map((r) => [r.day, r]));

  let monthOrders = 0;
  let monthSales = 0;
  for (const r of rows) {
    if (!r.day.startsWith(month)) continue;
    monthOrders += r.orders;
    monthSales += r.sales;
  }
  const todayRow = byDay.get(today);

  return {
    sales: isAdmin ? { today: todayRow?.sales ?? 0, month: monthSales } : null,
    orders: { today: todayRow?.orders ?? 0, month: monthOrders },
    pendingConfirmation: pendingOrderCount(db),
    lowStock: listLowStock(db).items.length,
    chart: days.map((day) => {
      const r = byDay.get(day);
      return { day, orders: r?.orders ?? 0, sales: isAdmin ? (r?.sales ?? 0) : null };
    }),
    latestOrders: listAdminOrders(db, adminOrderListQuerySchema.parse({ pageSize: 10 })).orders,
  };
}
