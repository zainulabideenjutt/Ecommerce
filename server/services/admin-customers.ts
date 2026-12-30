import { and, count, desc, eq, inArray, or, sql, type SQL } from "drizzle-orm";
import type {
  AdminCustomerDetail,
  AdminCustomerListQuery,
  AdminCustomerListResult,
  AdminCustomerRow,
  AdminCustomerUpdateInput,
} from "@/shared/admin-customers";
import { can } from "@/shared/permissions";
import { visibleEmail } from "@/shared/placeholder-email";
import type { StaffUser } from "../auth/middleware";
import { isStaffRole } from "../auth/permissions";
import { likePattern, type Conn, type DB } from "../db/client";
import { addresses, cities, orderItems, orders, phoneBlacklist, session as sessionTable, user } from "../db/schema";
import { AppError, forbidden, notFound } from "../lib/errors";
import { logActivity } from "./activity-log";
import { listCustomerAddresses } from "./customer-account";
import { imagesByKey, statusLabel } from "./orders";
import { netSales } from "./sales";

function customerSearchCondition(q: string): SQL {
  const trimmed = q.trim();
  const compact = trimmed.replace(/[\s\-+().]/g, "");
  const likeTerm = likePattern(trimmed);
  if (/^\d+$/.test(compact)) {
    const phoneDigits = compact.startsWith("0092")
      ? compact.slice(2)
      : compact.startsWith("0")
        ? `92${compact.slice(1)}`
        : compact;
    return or(
      sql`${user.name} like ${likeTerm} escape '\\'`,
      sql`${user.email} like ${likeTerm} escape '\\'`,
      sql`${user.phoneNumber} like ${likePattern(phoneDigits, "contains", false)}`,
    )!;
  }
  return or(
    sql`${user.name} like ${likeTerm} escape '\\'`,
    sql`${user.email} like ${likeTerm} escape '\\'`,
  )!;
}

const orderCountSql = sql<number>`(
  select count(*) from ${orders}
  where ${orders.userId} = ${user.id}
     or (${user.phoneNumberVerified} = 1 and ${user.phoneNumber} is not null and ${orders.phone} = ${user.phoneNumber})
)`.mapWith(Number);

const totalSpentSql = sql<number>`(
  select coalesce(sum(${netSales}), 0) from ${orders}
  where ${orders.userId} = ${user.id}
     or (${user.phoneNumberVerified} = 1 and ${user.phoneNumber} is not null and ${orders.phone} = ${user.phoneNumber})
)`.mapWith(Number);

const returnedCountSql = sql<number>`(
  select count(*) from ${orders}
  where (${orders.userId} = ${user.id}
     or (${user.phoneNumberVerified} = 1 and ${user.phoneNumber} is not null and ${orders.phone} = ${user.phoneNumber}))
    and ${orders.status} in ('returned', 'refunded')
)`.mapWith(Number);

// The default saved address, otherwise the newest one.
const primaryCitySql = sql<string | null>`(
  select ${cities.name} from ${addresses}
  inner join ${cities} on ${cities.id} = ${addresses.cityId}
  where ${addresses.userId} = ${user.id}
  order by ${addresses.isDefault} desc, ${addresses.id} desc limit 1
)`;

const codBlockedSql = sql<number>`(
  case when ${user.phoneNumber} is not null
    and exists(select 1 from ${phoneBlacklist} where ${phoneBlacklist.phone} = ${user.phoneNumber})
  then 1 else 0 end
)`.mapWith(Boolean);

export function listAdminCustomers(db: Conn, query: AdminCustomerListQuery): AdminCustomerListResult {
  const where: SQL[] = [eq(user.role, "customer")];
  if (query.q && query.q.trim().length > 0) {
    where.push(customerSearchCondition(query.q));
  }
  if (query.segment === "banned") {
    where.push(eq(user.banned, true));
  } else if (query.segment === "cod_blocked") {
    where.push(
      sql`${user.phoneNumber} is not null and exists(select 1 from ${phoneBlacklist} where ${phoneBlacklist.phone} = ${user.phoneNumber})`,
    );
  } else if (query.segment === "repeat") {
    where.push(
      sql`(
        select count(*) from ${orders}
        where ${orders.userId} = ${user.id}
           or (${user.phoneNumberVerified} = 1 and ${user.phoneNumber} is not null and ${orders.phone} = ${user.phoneNumber})
      ) >= 2`,
    );
  }

  const filter = and(...where)!;
  const total = db.select({ n: count() }).from(user).where(filter).get()?.n ?? 0;
  if (total === 0) {
    return { customers: [], total: 0, page: query.page, pageSize: query.pageSize };
  }

  const rows = db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      phoneNumber: user.phoneNumber,
      phoneNumberVerified: user.phoneNumberVerified,
      banned: user.banned,
      codBlocked: codBlockedSql,
      orderCount: orderCountSql,
      totalSpentPaisa: totalSpentSql,
      returnedCount: returnedCountSql,
      primaryCity: primaryCitySql,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(filter)
    .orderBy(desc(user.createdAt), desc(user.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize)
    .all();

  const customers: AdminCustomerRow[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: visibleEmail(r.email),
    phoneNumber: r.phoneNumber ?? null,
    phoneNumberVerified: Boolean(r.phoneNumberVerified),
    banned: Boolean(r.banned),
    codBlocked: Boolean(r.codBlocked),
    orderCount: r.orderCount,
    totalSpentPaisa: r.totalSpentPaisa,
    returnedCount: r.returnedCount,
    primaryCity: r.primaryCity,
    createdAt: r.createdAt.getTime(),
  }));

  return { customers, total, page: query.page, pageSize: query.pageSize };
}

export function getAdminCustomerDetail(db: Conn, customerId: string): AdminCustomerDetail {
  const row = db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      phoneNumber: user.phoneNumber,
      phoneNumberVerified: user.phoneNumberVerified,
      banned: user.banned,
      banReason: user.banReason,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(eq(user.id, customerId))
    .get();

  if (!row) throw notFound("Customer not found.");
  if (isStaffRole(row.role)) throw forbidden();

  const phone = row.phoneNumber ?? null;
  const blacklist = phone
    ? db.select().from(phoneBlacklist).where(eq(phoneBlacklist.phone, phone)).get()
    : undefined;

  const orderMatch =
    row.phoneNumberVerified && phone
      ? or(eq(orders.userId, row.id), eq(orders.phone, phone))
      : eq(orders.userId, row.id);

  const customerOrders = db
    .select()
    .from(orders)
    .where(orderMatch)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .all();

  const orderIds = customerOrders.map((o) => o.id);
  const items = orderIds.length
    ? db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds)).orderBy(orderItems.id).all()
    : [];
  const images = imagesByKey(
    db,
    items.flatMap((i) => (i.imageKey ? [i.imageKey] : [])),
  );

  let deliveredOrders = 0;
  let returnedOrders = 0;
  for (const o of customerOrders) {
    if (o.status === "delivered") deliveredOrders++;
    if (o.status === "returned" || o.status === "refunded") returnedOrders++;
  }
  const totalSpentPaisa = db.select({ n: sql<number>`coalesce(sum(${netSales}), 0)`.mapWith(Number) }).from(orders).where(orderMatch).get()?.n ?? 0;

  const savedAddresses = listCustomerAddresses(db, row.id);

  return {
    id: row.id,
    name: row.name,
    email: visibleEmail(row.email),
    phoneNumber: phone,
    phoneNumberVerified: Boolean(row.phoneNumberVerified),
    banned: Boolean(row.banned),
    banReason: row.banReason ?? null,
    codBlocked: Boolean(blacklist),
    codBlockReason: blacklist?.reason ?? null,
    orderCount: customerOrders.length,
    deliveredOrders,
    returnedOrders,
    returnedCount: returnedOrders,
    primaryCity: (savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0])?.cityName ?? null,
    totalSpentPaisa,
    createdAt: row.createdAt.getTime(),
    addresses: savedAddresses,
    orders: customerOrders.slice(0, 50).map((o) => {
      const mine = items.filter((i) => i.orderId === o.id);
      const first = mine[0];
      return {
        orderNumber: o.orderNumber,
        status: o.status,
        statusLabel: statusLabel(o.status),
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        grandTotal: o.grandTotal,
        itemCount: mine.reduce((n, i) => n + i.qty, 0),
        firstItemName: first?.productName ?? "",
        firstItemImage: first?.imageKey ? (images.get(first.imageKey) ?? null) : null,
        createdAt: o.createdAt,
      };
    }),
  };
}

export async function updateAdminCustomer(
  db: DB,
  actor: StaffUser,
  customerId: string,
  input: AdminCustomerUpdateInput,
  meta: { headers: Headers; ipAddress?: string | null; now?: number },
): Promise<AdminCustomerDetail> {
  const now = meta.now ?? Date.now();
  const target = db
    .select({
      id: user.id,
      role: user.role,
      banned: user.banned,
      phoneNumber: user.phoneNumber,
    })
    .from(user)
    .where(eq(user.id, customerId))
    .get();

  if (!target) throw notFound("Customer not found.");
  if (isStaffRole(target.role) || target.role !== "customer") throw forbidden();

  if (input.banned !== undefined && input.banned !== Boolean(target.banned)) {
    // Update directly in DB (target.role === "customer" is guaranteed above) and revoke
    // sessions immediately so permitted staff with customers.edit aren't blocked by
    // Better Auth's admin-only banUser endpoint.
    const reason = input.banned ? input.banReason?.trim() || `Blocked by ${actor.name}` : null;
    db.transaction((tx) => {
      tx.update(user)
        .set({ banned: input.banned, banReason: reason, banExpires: null, updatedAt: new Date(now) })
        .where(eq(user.id, customerId))
        .run();
      if (input.banned) {
        tx.delete(sessionTable).where(eq(sessionTable.userId, customerId)).run();
      }
    });
    logActivity(
      db,
      actor,
      {
        action: input.banned ? "customer.ban" : "customer.unban",
        entityType: "user",
        entityId: customerId,
        meta: { reason: input.banReason ?? null },
        ipAddress: meta.ipAddress,
      },
      now,
    );
  }

  if (input.codBlocked !== undefined) {
    if (!target.phoneNumber) {
      throw new AppError(422, "NO_PHONE", "Customer has no mobile number on file to block from COD.", {
        codBlocked: ["Customer has no mobile number on file to block from COD."],
      });
    }
    const phone = target.phoneNumber;
    const existingBlacklist = db
      .select({ phone: phoneBlacklist.phone })
      .from(phoneBlacklist)
      .where(eq(phoneBlacklist.phone, phone))
      .get();

    if (input.codBlocked && !existingBlacklist) {
      if (!can(actor, "blacklist.add")) throw forbidden();
      const reason = input.codBlockReason?.trim() || "Blocked from customer CRM";
      db.insert(phoneBlacklist)
        .values({ phone, reason, createdBy: actor.id, createdAt: now })
        .onConflictDoNothing()
        .run();
      logActivity(
        db,
        actor,
        {
          action: "blacklist.add",
          entityType: "phone",
          entityId: phone,
          meta: { customerId, phone, reason },
          ipAddress: meta.ipAddress,
        },
        now,
      );
    } else if (!input.codBlocked && existingBlacklist) {
      if (!can(actor, "blacklist.remove")) throw forbidden();
      db.delete(phoneBlacklist).where(eq(phoneBlacklist.phone, phone)).run();
      logActivity(
        db,
        actor,
        {
          action: "blacklist.remove",
          entityType: "phone",
          entityId: phone,
          meta: { customerId, phone },
          ipAddress: meta.ipAddress,
        },
        now,
      );
    }
  }

  return getAdminCustomerDetail(db, customerId);
}
