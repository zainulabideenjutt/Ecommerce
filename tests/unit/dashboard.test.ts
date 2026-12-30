import { beforeEach, describe, expect, it } from "vitest";
import type { DB } from "@/server/db/client";
import { openDatabase, runMigrations } from "@/server/db/local";
import { orders } from "@/server/db/schema";
import { seedSettings } from "@/server/db/seed/settings";
import { getDashboard, karachiDay, karachiDayStart, lastDays } from "@/server/services/dashboard";
import type { OrderStatus } from "@/shared/orders";

// Phase 9 dashboard (FR-A1.1, FR-A1.2): Asia/Karachi day buckets (UTC+5, no DST), today vs month vs
// 30-day chart, "sales" excludes cancelled/returned/refunded, Staff never gets sales (FR-A8.1).

const H = 3_600_000;
const D = 24 * H;
/** Karachi wall-clock time → UTC ms. */
const pkt = (iso: string) => Date.parse(`${iso}+05:00`);

describe("karachiDay / karachiDayStart / lastDays", () => {
  it("buckets by Asia/Karachi calendar day, not UTC", () => {
    expect(karachiDay(Date.parse("2026-02-28T18:59:59.999Z"))).toBe("2026-02-28");
    expect(karachiDay(Date.parse("2026-02-28T19:00:00.000Z"))).toBe("2026-03-01");
    expect(karachiDay(Date.parse("2026-12-31T19:30:00Z"))).toBe("2027-01-01");
    expect(karachiDay(pkt("2026-06-15T23:59:59"))).toBe("2026-06-15");
  });

  it("karachiDayStart returns the UTC instant of Karachi midnight", () => {
    expect(karachiDayStart("2026-03-01")).toBe(Date.parse("2026-02-28T19:00:00Z"));
    expect(karachiDay(karachiDayStart("2026-03-01"))).toBe("2026-03-01");
    expect(karachiDay(karachiDayStart("2026-03-01") - 1)).toBe("2026-02-28");
  });

  it("lastDays gives 30 consecutive days, oldest first, ending today (leap and year edges)", () => {
    const days = lastDays(pkt("2026-03-01T00:30:00"));
    expect(days).toHaveLength(30);
    expect(days[29]).toBe("2026-03-01");
    expect(days[28]).toBe("2026-02-28");
    expect(days[0]).toBe("2026-01-31");
    expect(new Set(days).size).toBe(30);
    expect(lastDays(pkt("2028-03-01T10:00:00"), 3)).toEqual(["2028-02-28", "2028-02-29", "2028-03-01"]);
    expect(lastDays(pkt("2027-01-01T01:00:00"), 2)).toEqual(["2026-12-31", "2027-01-01"]);
  });
});

describe("getDashboard", () => {
  let db: DB;
  let seq = 0;

  function addOrder(createdAt: number, grandTotal: number, status: OrderStatus = "pending_confirmation") {
    seq += 1;
    return db
      .insert(orders)
      .values({
        orderNumber: `ZW-T${String(seq).padStart(5, "0")}`,
        status,
        paymentMethod: "cod",
        customerName: `Customer ${seq}`,
        phone: "+923001234567",
        cityName: "Lahore",
        province: "Punjab",
        addressLine: "House 1, Street 2",
        subtotal: grandTotal,
        grandTotal,
        createdAt,
        updatedAt: createdAt,
      })
      .returning({ id: orders.id })
      .get().id;
  }

  beforeEach(() => {
    db = openDatabase(":memory:") as unknown as DB;
    runMigrations(db);
    seedSettings(db);
  });

  it("is empty but complete with no orders", () => {
    const now = pkt("2026-03-15T12:00:00");
    const d = getDashboard(db, { role: "admin", permissions: [] }, now);
    expect(d.sales).toEqual({ today: 0, month: 0 });
    expect(d.orders).toEqual({ today: 0, month: 0 });
    expect(d.pendingConfirmation).toBe(0);
    expect(d.lowStock).toBe(0);
    expect(d.latestOrders).toEqual([]);
    expect(d.chart).toHaveLength(30);
    expect(d.chart.every((p) => p.orders === 0 && p.sales === 0)).toBe(true);
    expect(d.chart.map((p) => p.day)).toEqual(lastDays(now));
  });

  it("splits today, month and the 30-day chart on Karachi day boundaries", () => {
    const now = pkt("2026-03-15T12:00:00");
    addOrder(pkt("2026-03-15T00:00:30"), 100_000); // today (still 14 March in UTC)
    addOrder(pkt("2026-03-15T11:00:00"), 250_000, "delivered"); // today
    addOrder(pkt("2026-03-14T23:59:00"), 40_000, "confirmed"); // yesterday, this month
    addOrder(pkt("2026-03-01T00:10:00"), 30_000, "shipped"); // first minute-ish of the month
    addOrder(pkt("2026-02-28T23:50:00"), 70_000, "delivered"); // last month, in chart
    addOrder(pkt("2026-02-14T09:00:00"), 11_000, "delivered"); // oldest chart day (15 Mar − 29)
    addOrder(pkt("2026-02-13T23:00:00"), 99_000, "delivered"); // outside the chart

    const d = getDashboard(db, { role: "admin", permissions: [] }, now);
    expect(d.orders).toEqual({ today: 2, month: 4 });
    expect(d.sales).toEqual({ today: 350_000, month: 420_000 });
    expect(d.chart[0]).toEqual({ day: "2026-02-14", orders: 1, sales: 11_000 });
    expect(d.chart.at(-1)).toEqual({ day: "2026-03-15", orders: 2, sales: 350_000 });
    const byDay = Object.fromEntries(d.chart.map((p) => [p.day, p]));
    expect(byDay["2026-03-14"]).toMatchObject({ orders: 1, sales: 40_000 });
    expect(byDay["2026-03-01"]).toMatchObject({ orders: 1, sales: 30_000 });
    expect(byDay["2026-02-28"]).toMatchObject({ orders: 1, sales: 70_000 });
    expect(byDay["2026-02-13"]).toBeUndefined();
    expect(d.chart.reduce((n, p) => n + p.orders, 0)).toBe(6);
  });

  it("excludes cancelled, returned and refunded orders from sales but still counts them as orders", () => {
    const now = pkt("2026-03-15T12:00:00");
    addOrder(pkt("2026-03-15T09:00:00"), 100_000, "confirmed");
    addOrder(pkt("2026-03-15T09:10:00"), 200_000, "cancelled");
    addOrder(pkt("2026-03-15T09:20:00"), 300_000, "returned");
    addOrder(pkt("2026-03-10T09:30:00"), 400_000, "refunded");
    addOrder(pkt("2026-03-10T09:40:00"), 50_000, "packed");

    const d = getDashboard(db, { role: "admin", permissions: [] }, now);
    expect(d.orders).toEqual({ today: 3, month: 5 });
    expect(d.sales).toEqual({ today: 100_000, month: 150_000 });
    expect(d.chart.at(-1)).toMatchObject({ orders: 3, sales: 100_000 });
    expect(d.chart.find((p) => p.day === "2026-03-10")).toMatchObject({ orders: 2, sales: 50_000 });
  });

  it("uses the Karachi month even when UTC is still in the previous month", () => {
    // 1 March 00:30 in Karachi = 28 Feb 19:30 UTC.
    const now = pkt("2026-03-01T00:30:00");
    addOrder(pkt("2026-03-01T00:05:00"), 10_000);
    addOrder(pkt("2026-02-28T23:55:00"), 20_000);
    const d = getDashboard(db, { role: "admin", permissions: [] }, now);
    expect(d.orders).toEqual({ today: 1, month: 1 });
    expect(d.sales).toEqual({ today: 10_000, month: 10_000 });
  });

  it("counts every pending order and lists the latest 10, newest first", () => {
    const now = pkt("2026-03-15T12:00:00");
    const ids: number[] = [];
    for (let i = 0; i < 12; i++) ids.push(addOrder(now - (12 - i) * H - 40 * D * (i === 0 ? 1 : 0), 10_000 + i));
    addOrder(now - H / 2, 5_000, "confirmed");
    const d = getDashboard(db, { role: "admin", permissions: [] }, now);
    expect(d.pendingConfirmation).toBe(12); // all-time, not just today
    expect(d.latestOrders).toHaveLength(10);
    expect(d.latestOrders[0]).toMatchObject({ status: "confirmed", grandTotal: 5_000 });
    const times = d.latestOrders.map((o) => o.createdAt);
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    expect(d.latestOrders.map((o) => o.id)).not.toContain(ids[0]);
    expect(d.latestOrders[1]).toMatchObject({ id: ids[11], orderNumber: expect.any(String), cityName: "Lahore" });
  });

  it("never gives Staff any sales figure", () => {
    const now = pkt("2026-03-15T12:00:00");
    addOrder(pkt("2026-03-15T09:00:00"), 100_000, "delivered");
    const d = getDashboard(db, { role: "staff", permissions: [] }, now);
    expect(d.sales).toBeNull();
    expect(d.orders).toEqual({ today: 1, month: 1 });
    expect(d.chart).toHaveLength(30);
    expect(d.chart.every((p) => p.sales === null)).toBe(true);
    expect(d.chart.at(-1)!.orders).toBe(1);
  });
});
