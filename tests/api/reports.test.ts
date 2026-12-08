import { inflateRawSync } from "node:zlib";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, categories, orderItems, orders, products } from "@/server/db/schema";
import { resetEnvCache } from "@/server/lib/env";
import type { OrderStatus } from "@/shared/orders";
import type { CityReport, PaymentMethodReport, SalesReport, TopProductsReport } from "@/shared/reports";
import type { PaymentMethod } from "@/shared/settings";
import { authed, createUser, ORIGIN, signIn } from "../setup/auth";

// Phase 18: GET /api/admin/reports/:report (FR-A7.1). Totals must match the seeded orders:
// Asia/Karachi days, cancelled/returned/refunded are not sales, Staff can't see reports.

const D = 86_400_000;
const at = (day: string, time = "12:00") => Date.parse(`${day}T${time}:00+05:00`);

let admin: string;
let staff: string;
let seq = 0;

beforeAll(() => resetEnvCache());

beforeEach(async () => {
  seq = 0;
  await createUser("admin");
  await createUser("staff");
  admin = await signIn("admin@zainwear.test");
  staff = await signIn("staff@zainwear.test");
});

interface Line {
  productId: number | null;
  name: string;
  sku: string;
  qty: number;
  unit: number;
}

/** Inserts an order with its lines; money in paisa. */
function seedOrder(o: {
  createdAt: number;
  status?: OrderStatus;
  method?: PaymentMethod;
  city?: [string, string];
  lines: Line[];
  discount?: number;
  delivery?: number;
}) {
  seq += 1;
  const subtotal = o.lines.reduce((n, l) => n + l.qty * l.unit, 0);
  const discount = o.discount ?? 0;
  const delivery = o.delivery ?? 0;
  const [cityName, province] = o.city ?? ["Lahore", "Punjab"];
  const row = getDb()
    .insert(orders)
    .values({
      orderNumber: String(20000 + seq),
      status: o.status ?? "delivered",
      paymentMethod: o.method ?? "cod",
      customerName: "Bilal Ahmed",
      phone: "+923001234567",
      cityName,
      province,
      addressLine: "House 1, Street 2",
      subtotal,
      discountTotal: discount,
      deliveryFee: delivery,
      grandTotal: subtotal - discount + delivery,
      createdAt: o.createdAt,
      updatedAt: o.createdAt,
    })
    .returning({ id: orders.id, grandTotal: orders.grandTotal })
    .get();
  getDb()
    .insert(orderItems)
    .values(
      o.lines.map((l) => ({
        orderId: row.id,
        productId: l.productId,
        productName: l.name,
        sku: l.sku,
        unitPrice: l.unit,
        listPrice: l.unit,
        qty: l.qty,
        lineTotal: l.qty * l.unit,
      })),
    )
    .run();
  return row;
}

const fleece = (qty: number, sku = "ZW-FLC-M"): Line => ({ productId: 1, name: "Zain Pro Fleece Tracksuit", sku, qty, unit: 500_000 });
const mesh = (qty: number): Line => ({ productId: 2, name: "Apex Mesh Tracksuit", sku: "ZW-MSH-L", qty, unit: 300_000 });

async function getJson<T>(path: string, cookie = admin): Promise<T> {
  const res = await app.request(path, authed(cookie));
  const text = await res.text();
  expect(res.status, text).toBe(200);
  return JSON.parse(text) as T;
}

function seedDecember() {
  // 1 Dec: two sales, 23:59 Karachi still counts for 1 Dec.
  const a = seedOrder({ createdAt: at("2026-12-01", "09:00"), lines: [fleece(2)], discount: 50_000, delivery: 20_000 });
  const b = seedOrder({ createdAt: at("2026-12-01", "23:59"), method: "jazzcash", city: ["Karachi", "Sindh"], lines: [mesh(1), fleece(1, "ZW-FLC-L")] });
  // 2 Dec 00:00 Karachi (still 1 Dec in UTC) belongs to 2 Dec.
  const c = seedOrder({ createdAt: at("2026-12-02", "00:00"), method: "easypaisa", city: ["Karachi", "Sindh"], lines: [mesh(3)] });
  // Not sales.
  seedOrder({ createdAt: at("2026-12-01"), status: "cancelled", lines: [fleece(5)] });
  seedOrder({ createdAt: at("2026-12-02"), status: "returned", lines: [fleece(5)] });
  seedOrder({ createdAt: at("2026-12-02"), status: "refunded", lines: [mesh(5)] });
  // Outside the range.
  seedOrder({ createdAt: at("2026-11-30", "23:59"), lines: [fleece(9)] });
  seedOrder({ createdAt: at("2026-12-04", "00:00"), lines: [fleece(9)] });
  return { a, b, c };
}

describe("GET /api/admin/reports/:report", () => {
  it("is for Admins only: 401 signed out, 403 for Staff, 404 for an unknown report", async () => {
    expect((await app.request("/api/admin/reports/sales", { headers: { origin: ORIGIN } })).status).toBe(401);
    expect((await app.request("/api/admin/reports/sales", authed(staff))).status).toBe(403);
    expect((await app.request("/api/admin/reports/sales?format=csv", authed(staff))).status).toBe(403);
    const res = await app.request("/api/admin/reports/profit", authed(admin));
    expect(res.status).toBe(422);
  });

  it("sales by day match the seeded orders on Karachi days, with empty days as zero", async () => {
    const { a, b, c } = seedDecember();
    const r = await getJson<SalesReport>("/api/admin/reports/sales?from=2026-12-01&to=2026-12-03");
    expect(r.range).toEqual({ from: "2026-12-01", to: "2026-12-03" });
    expect(r.rows.map((x) => x.period)).toEqual(["2026-12-03", "2026-12-02", "2026-12-01"]);
    expect(r.rows[2]).toEqual({
      period: "2026-12-01",
      orders: 2,
      items: 4,
      subtotal: 1_000_000 + 800_000,
      discounts: 50_000,
      delivery: 20_000,
      netSales: a.grandTotal + b.grandTotal,
    });
    expect(r.rows[1]).toMatchObject({ period: "2026-12-02", orders: 1, items: 3, netSales: c.grandTotal });
    expect(r.rows[0]).toEqual({ period: "2026-12-03", orders: 0, items: 0, subtotal: 0, discounts: 0, delivery: 0, netSales: 0 });
    const net = a.grandTotal + b.grandTotal + c.grandTotal;
    expect(r.totals).toEqual({ orders: 3, items: 7, subtotal: 2_700_000, discounts: 50_000, delivery: 20_000, netSales: net, averageOrder: Math.round(net / 3) });
  });

  it("groups by month", async () => {
    seedDecember();
    const r = await getJson<SalesReport>("/api/admin/reports/sales?from=2026-11-01&to=2026-12-31&groupBy=month");
    expect(r.rows.map((x) => [x.period, x.orders])).toEqual([
      ["2026-12", 4],
      ["2026-11", 1],
    ]);
  });

  it("top products add up units and revenue per product, best seller first", async () => {
    seedDecember();
    const r = await getJson<TopProductsReport>("/api/admin/reports/top-products?from=2026-12-01&to=2026-12-03");
    // Fleece: 2 + 1 units = Rs. 15,000; Mesh: 1 + 3 units = Rs. 12,000. Ranked by revenue.
    expect(r.rows.map((x) => [x.rank, x.name, x.units, x.revenue])).toEqual([
      [1, "Zain Pro Fleece Tracksuit", 3, 1_500_000],
      [2, "Apex Mesh Tracksuit", 4, 1_200_000],
    ]);
    expect(r.rows[0]!.sku).toBe("ZW-FLC-M"); // the SKU with the most units
    expect(r.rows.map((x) => x.share)).toEqual([55.6, 44.4]);
    expect(r.totals).toEqual({ units: 7, revenue: 2_700_000 });
    expect(r.rows.reduce((n, x) => n + x.share, 0)).toBeCloseTo(100, 0);
  });

  it("top products mark deleted products so the table doesn't link to a missing page", async () => {
    seedDecember();
    const now = Date.now();
    const cat = getDb().insert(categories).values({ name: "Men", slug: "men", createdAt: now, updatedAt: now }).returning().get();
    const base = { categoryId: cat.id, price: 500_000, createdAt: now, updatedAt: now };
    getDb().insert(products).values([
      { ...base, id: 1, name: "Zain Pro Fleece Tracksuit", slug: "fleece" },
      { ...base, id: 2, name: "Apex Mesh Tracksuit", slug: "mesh~deleted-2", deletedAt: now },
    ]).run();
    const r = await getJson<TopProductsReport>("/api/admin/reports/top-products?from=2026-12-01&to=2026-12-03");
    expect(r.rows.map((x) => [x.productId, x.deleted])).toEqual([
      [1, false],
      [2, true],
    ]);
    // The deleted product's sales still count.
    expect(r.totals.revenue).toBe(2_700_000);
  });

  it("by city and by payment method split the same net sales", async () => {
    const { a, b, c } = seedDecember();
    const city = await getJson<CityReport>("/api/admin/reports/by-city?from=2026-12-01&to=2026-12-03");
    expect(city.rows.map((x) => [x.city, x.province, x.orders, x.netSales])).toEqual([
      ["Karachi", "Sindh", 2, b.grandTotal + c.grandTotal],
      ["Lahore", "Punjab", 1, a.grandTotal],
    ]);
    const pay = await getJson<PaymentMethodReport>("/api/admin/reports/by-payment-method?from=2026-12-01&to=2026-12-03");
    expect(Object.fromEntries(pay.rows.map((x) => [x.method, [x.orders, x.netSales]]))).toEqual({
      cod: [1, a.grandTotal],
      jazzcash: [1, b.grandTotal],
      easypaisa: [1, c.grandTotal],
    });
    expect(pay.totals.netSales).toBe(city.totals.netSales);
  });

  it("defaults to the last 30 days ending today and rejects bad ranges", async () => {
    const r = await getJson<SalesReport>("/api/admin/reports/sales");
    expect(r.rows).toHaveLength(30);
    const today = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
    expect(r.range.to).toBe(today);
    expect(Date.parse(r.range.to) - Date.parse(r.range.from)).toBe(29 * D);

    for (const q of ["from=2026-12-05&to=2026-12-01", "from=2026-02-30", "from=05-12-2026"]) {
      const res = await app.request(`/api/admin/reports/sales?${q}`, authed(admin));
      expect(res.status, q).toBe(422);
    }
  });

  it("exports CSV and Excel files with the same totals and logs the export", async () => {
    const { a, b, c } = seedDecember();
    const csvRes = await app.request("/api/admin/reports/sales?from=2026-12-01&to=2026-12-03&format=csv", authed(admin));
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get("content-type")).toContain("text/csv");
    expect(csvRes.headers.get("content-disposition")).toContain("sales-report-sales-2026-12-01-to-2026-12-03.csv");
    const csv = await csvRes.text();
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe("Date,Orders,Items,Subtotal (Rs.),Discounts (Rs.),Delivery (Rs.),Net sales (Rs.)");
    expect(lines[3]).toBe(`01 Dec 2026,2,4,18000,500,200,${(a.grandTotal + b.grandTotal) / 100}`);
    expect(lines.at(-1)).toBe(`Total,3,7,27000,500,200,${(a.grandTotal + b.grandTotal + c.grandTotal) / 100}`);

    const xlsxRes = await app.request("/api/admin/reports/by-city?from=2026-12-01&to=2026-12-03&format=xlsx", authed(admin));
    expect(xlsxRes.status).toBe(200);
    expect(xlsxRes.headers.get("content-type")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const bytes = new Uint8Array(await xlsxRes.arrayBuffer());
    expect([...bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]); // a zip
    const sheet = readSheet(bytes);
    expect(sheet).toContain("Karachi");
    expect(sheet).toContain(`<v>${(b.grandTotal + c.grandTotal) / 100}</v>`);

    const logged = getDb().select().from(activityLog).all().filter((l) => l.action === "report.export");
    expect(logged.map((l) => l.entityId)).toEqual(["sales", "by-city"]);
  });
});

/** The worksheet XML of an .xlsx made by our writer (entries are in a known order). */
function readSheet(bytes: Uint8Array): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  while (view.getUint32(pos, true) === 0x04034b50) {
    const size = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 30, pos + 30 + nameLen));
    const start = pos + 30 + nameLen;
    if (name === "xl/worksheets/sheet1.xml") return new TextDecoder().decode(inflateRawSync(bytes.subarray(start, start + size)));
    pos = start + size;
  }
  throw new Error("no sheet");
}
