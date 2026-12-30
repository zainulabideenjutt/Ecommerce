import { and, asc, count, desc, eq, exists, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { t } from "@/i18n";
import {
  CUSTOMER_ORDER_GROUPS,
  CUSTOMER_ORDER_GROUP_STATUSES,
  type CustomerOrderPeriod,
  type AddressDTO,
  type AddressInput,
  type AddressUpdateInput,
  type ChangePasswordInput,
  type CustomerOrdersQuery,
  type CustomerOrdersResult,
  type CustomerProfileDTO,
  type UpdateProfileInput,
} from "@/shared/account";
import { CUSTOMER_CANCELLABLE } from "@/shared/orders";
import { isPlaceholderEmail, visibleEmail } from "@/shared/placeholder-email";
import { WISHLIST_MAX_ITEMS, type WishlistItemDTO, type WishlistMergeInput } from "@/shared/wishlist";
import { getAuth } from "../auth";
import type { AuthenticatedUser } from "../auth/middleware";
import { likePattern, type Conn, type DB } from "../db/client";
import {
  addresses,
  cities,
  orderItems,
  orders,
  products,
  productVariants,
  user,
  wishlistItems,
} from "../db/schema";
import { AppError, conflict, notFound } from "../lib/errors";
import { imagesByKey, statusLabel } from "./orders";
import { cardColumns, hydrateProductCards, loadActiveCategories } from "./storefront-catalog";

/** Orders that belong to a customer: placed while signed in, or with their verified number. */
export function customerOrderWhere(userId: string, phoneNumber: string | null, phoneNumberVerified: boolean) {
  if (phoneNumberVerified && phoneNumber) {
    return or(eq(orders.userId, userId), eq(orders.phone, phoneNumber));
  }
  return eq(orders.userId, userId);
}

export function getCustomerProfile(db: Conn, userId: string): CustomerProfileDTO {
  const row = db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      phoneNumber: user.phoneNumber,
      phoneNumberVerified: user.phoneNumberVerified,
      createdAt: user.createdAt,
    })
    .from(user)
    .where(eq(user.id, userId))
    .get();
  if (!row) throw notFound();

  const orderWhere = customerOrderWhere(row.id, row.phoneNumber ?? null, Boolean(row.phoneNumberVerified));
  const totalOrders = db.select({ n: count() }).from(orders).where(orderWhere).get()?.n ?? 0;
  const inProgressOrders =
    db
      .select({ n: count() })
      .from(orders)
      .where(and(orderWhere, inArray(orders.status, ["pending_confirmation", "confirmed", "packed", "shipped"])))
      .get()?.n ?? 0;
  const savedAddresses = db.select({ n: count() }).from(addresses).where(eq(addresses.userId, userId)).get()?.n ?? 0;
  const wishlistCount =
    db.select({ n: count() }).from(wishlistItems).where(eq(wishlistItems.userId, userId)).get()?.n ?? 0;

  return {
    id: row.id,
    name: row.name,
    email: visibleEmail(row.email),
    phoneNumber: row.phoneNumber ?? null,
    phoneNumberVerified: Boolean(row.phoneNumberVerified),
    createdAt: row.createdAt.getTime(),
    stats: {
      totalOrders,
      inProgressOrders,
      savedAddresses,
      wishlistItems: wishlistCount,
    },
  };
}

export function updateCustomerProfile(
  db: DB,
  userId: string,
  input: UpdateProfileInput,
): CustomerProfileDTO {
  const current = db
    .select({ id: user.id, name: user.name, email: user.email, phoneNumber: user.phoneNumber })
    .from(user)
    .where(eq(user.id, userId))
    .get();
  if (!current) throw notFound();

  const patch: Partial<typeof user.$inferInsert> = {};
  if (input.name !== undefined) {
    patch.name = input.name.trim();
  }
  if (input.phoneNumber !== undefined) {
    const nextPhone = input.phoneNumber ? input.phoneNumber : null;
    if (nextPhone !== (current.phoneNumber ?? null)) {
      // A phone-only account signs in with this number, so it can be changed but not removed.
      if (!nextPhone && isPlaceholderEmail(current.email)) {
        throw new AppError(422, "VALIDATION_ERROR", t("auth.error.phoneRequired"), {
          phoneNumber: [t("auth.error.phoneRequired")],
        });
      }
      if (nextPhone) {
        const taken = db
          .select({ id: user.id })
          .from(user)
          .where(and(eq(user.phoneNumber, nextPhone), ne(user.id, userId)))
          .get();
        if (taken) {
          throw conflict("PHONE_TAKEN", t("auth.error.phoneTaken"), {
            phoneNumber: [t("auth.error.phoneTaken")],
          });
        }
      }
      patch.phoneNumber = nextPhone;
      patch.phoneNumberVerified = false;
    }
  }

  if (Object.keys(patch).length > 0) {
    db.update(user).set(patch).where(eq(user.id, userId)).run();
  }
  return getCustomerProfile(db, userId);
}

export async function changeCustomerPassword(headers: Headers, input: ChangePasswordInput): Promise<Headers | null> {
  try {
    const res = await getAuth().api.changePassword({
      headers,
      body: {
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
        revokeOtherSessions: true,
      },
      returnHeaders: true,
    });
    return res.headers ?? null;
  } catch {
    throw new AppError(422, "VALIDATION_ERROR", "Current password is incorrect.", {
      currentPassword: ["Current password is incorrect."],
    });
  }
}

function addressRows(db: Conn, userId: string, addressId?: number): AddressDTO[] {
  const where = addressId !== undefined ? and(eq(addresses.userId, userId), eq(addresses.id, addressId)) : eq(addresses.userId, userId);
  return db
    .select({
      id: addresses.id,
      label: addresses.label,
      fullName: addresses.fullName,
      phone: addresses.phone,
      cityId: addresses.cityId,
      cityName: cities.name,
      province: cities.province,
      codEnabled: cities.codEnabled,
      addressLine: addresses.addressLine,
      isDefault: addresses.isDefault,
      createdAt: addresses.createdAt,
      updatedAt: addresses.updatedAt,
    })
    .from(addresses)
    .innerJoin(cities, eq(cities.id, addresses.cityId))
    .where(where)
    .orderBy(desc(addresses.isDefault), desc(addresses.updatedAt), desc(addresses.id))
    .all();
}

export function listCustomerAddresses(db: Conn, userId: string): AddressDTO[] {
  return addressRows(db, userId);
}

export function getCustomerAddress(db: Conn, userId: string, addressId: number): AddressDTO | null {
  return addressRows(db, userId, addressId)[0] ?? null;
}

function assertActiveCity(db: Conn, cityId: number): void {
  const city = db
    .select({ id: cities.id })
    .from(cities)
    .where(and(eq(cities.id, cityId), eq(cities.isActive, true)))
    .get();
  if (!city) {
    throw new AppError(422, "CITY_INVALID", t("orders.server.cityInvalid"), {
      cityId: [t("orders.server.cityInvalid")],
    });
  }
}

export function createCustomerAddress(
  db: DB,
  userId: string,
  input: AddressInput,
  now = Date.now(),
): AddressDTO {
  assertActiveCity(db, input.cityId);
  return db.transaction((tx) => {
    const isDefault = Boolean(input.isDefault);
    if (isDefault) {
      tx.update(addresses).set({ isDefault: false, updatedAt: now }).where(eq(addresses.userId, userId)).run();
    }
    const inserted = tx
      .insert(addresses)
      .values({
        userId,
        label: input.label ?? null,
        fullName: input.fullName,
        phone: input.phone,
        cityId: input.cityId,
        addressLine: input.addressLine,
        isDefault,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: addresses.id })
      .get();
    return addressRows(tx, userId, inserted.id)[0]!;
  });
}

export function updateCustomerAddress(
  db: DB,
  userId: string,
  addressId: number,
  input: AddressUpdateInput,
  now = Date.now(),
): AddressDTO {
  if (input.cityId !== undefined) {
    assertActiveCity(db, input.cityId);
  }
  return db.transaction((tx) => {
    const existing = tx
      .select({ id: addresses.id })
      .from(addresses)
      .where(and(eq(addresses.id, addressId), eq(addresses.userId, userId)))
      .get();
    if (!existing) throw notFound();

    if (input.isDefault === true) {
      tx.update(addresses).set({ isDefault: false, updatedAt: now }).where(eq(addresses.userId, userId)).run();
    }

    const patch: Partial<typeof addresses.$inferInsert> = { updatedAt: now };
    if (input.label !== undefined) patch.label = input.label ?? null;
    if (input.fullName !== undefined) patch.fullName = input.fullName;
    if (input.phone !== undefined) patch.phone = input.phone;
    if (input.cityId !== undefined) patch.cityId = input.cityId;
    if (input.addressLine !== undefined) patch.addressLine = input.addressLine;
    if (input.isDefault !== undefined) patch.isDefault = input.isDefault;

    tx.update(addresses)
      .set(patch)
      .where(and(eq(addresses.id, addressId), eq(addresses.userId, userId)))
      .run();

    return addressRows(tx, userId, addressId)[0]!;
  });
}

export function deleteCustomerAddress(db: DB, userId: string, addressId: number): void {
  const deleted = db
    .delete(addresses)
    .where(and(eq(addresses.id, addressId), eq(addresses.userId, userId)))
    .returning({ id: addresses.id })
    .get();
  if (!deleted) throw notFound();
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Pakistan is UTC+5 all year. */
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;

function periodStart(period: CustomerOrderPeriod, now: number): number {
  if (period === "30d") return now - 30 * DAY_MS;
  if (period === "6m") return now - 183 * DAY_MS;
  return Date.UTC(new Date(now + PKT_OFFSET_MS).getUTCFullYear(), 0, 1) - PKT_OFFSET_MS;
}

function orderSearchWhere(db: Conn, text: string) {
  const pattern = likePattern(text.replace(/^#/, ""));
  return or(
    sql`${orders.orderNumber} like ${pattern} escape '\\'`,
    exists(
      db
        .select({ one: sql`1` })
        .from(orderItems)
        .where(and(eq(orderItems.orderId, orders.id), sql`${orderItems.productName} like ${pattern} escape '\\'`)),
    ),
  );
}

export function listCustomerOrders(
  db: Conn,
  authUser: Pick<AuthenticatedUser, "id" | "phoneNumber" | "phoneNumberVerified">,
  query: CustomerOrdersQuery,
  now = Date.now(),
): CustomerOrdersResult {
  const owner = customerOrderWhere(authUser.id, authUser.phoneNumber, authUser.phoneNumberVerified);
  const allCount = db.select({ n: count() }).from(orders).where(owner).get()?.n ?? 0;
  // Everything except the status tab, so each tab can show how many it would list.
  const base = and(
    owner,
    query.q ? orderSearchWhere(db, query.q) : undefined,
    query.period ? gte(orders.createdAt, periodStart(query.period, now)) : undefined,
    query.payment ? eq(orders.paymentMethod, query.payment) : undefined,
  );
  const byStatus = new Map(
    db
      .select({ status: orders.status, n: count() })
      .from(orders)
      .where(base)
      .groupBy(orders.status)
      .all()
      .map((r) => [r.status, r.n]),
  );
  const counts = { all: [...byStatus.values()].reduce((a, b) => a + b, 0) } as CustomerOrdersResult["counts"];
  for (const group of CUSTOMER_ORDER_GROUPS) {
    counts[group] = CUSTOMER_ORDER_GROUP_STATUSES[group].reduce((n, status) => n + (byStatus.get(status) ?? 0), 0);
  }
  const total = query.status ? counts[query.status] : counts.all;
  const meta = { total, page: query.page, pageSize: query.pageSize, allCount, counts };
  if (total === 0) return { orders: [], ...meta };

  const direction = query.sort === "oldest" ? asc : desc;
  const rows = db
    .select()
    .from(orders)
    .where(and(base, query.status ? inArray(orders.status, [...CUSTOMER_ORDER_GROUP_STATUSES[query.status]]) : undefined))
    .orderBy(direction(orders.createdAt), direction(orders.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize)
    .all();

  if (rows.length === 0) return { orders: [], ...meta };

  const items = db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, rows.map((r) => r.id)))
    .orderBy(orderItems.id)
    .all();
  const images = imagesByKey(
    db,
    items.flatMap((i) => (i.imageKey ? [i.imageKey] : [])),
  );

  return {
    orders: rows.map((o) => {
      const mine = items.filter((i) => i.orderId === o.id);
      const first = mine[0];
      return {
        orderNumber: o.orderNumber,
        status: o.status,
        statusLabel: statusLabel(o.status),
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        canCancel: CUSTOMER_CANCELLABLE.includes(o.status),
        grandTotal: o.grandTotal,
        itemCount: mine.reduce((n, i) => n + i.qty, 0),
        firstItemName: first?.productName ?? "",
        firstItemImage: first?.imageKey ? (images.get(first.imageKey) ?? null) : null,
        createdAt: o.createdAt,
      };
    }),
    ...meta,
  };
}

export function listCustomerWishlist(db: Conn, userId: string, now = Date.now()): WishlistItemDTO[] {
  const saved = db
    .select()
    .from(wishlistItems)
    .where(eq(wishlistItems.userId, userId))
    .orderBy(desc(wishlistItems.createdAt), desc(wishlistItems.productId))
    .all();
  if (saved.length === 0) return [];

  const cats = loadActiveCategories(db);
  if (cats.activeIds.length === 0) return [];

  const productIds = saved.map((s) => s.productId);
  const rows = db
    .select(cardColumns)
    .from(products)
    .where(
      and(
        inArray(products.id, productIds),
        eq(products.status, "published"),
        isNull(products.deletedAt),
        inArray(products.categoryId, cats.activeIds),
      ),
    )
    .all();
  const cards = hydrateProductCards(db, rows, cats, now);
  const cardById = new Map(cards.map((c) => [c.id, c]));

  const items: WishlistItemDTO[] = [];
  for (const row of saved) {
    const product = cardById.get(row.productId);
    if (!product) continue;
    items.push({
      productId: row.productId,
      variantId: row.variantId ?? null,
      addedAt: row.createdAt,
      product,
    });
  }
  return items;
}

export function addToCustomerWishlist(
  db: DB,
  userId: string,
  input: { productId: number; variantId?: number | null },
  now = Date.now(),
): WishlistItemDTO[] {
  const cats = loadActiveCategories(db);
  const prod = db
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        eq(products.id, input.productId),
        eq(products.status, "published"),
        isNull(products.deletedAt),
        cats.activeIds.length ? inArray(products.categoryId, cats.activeIds) : eq(products.id, -1),
      ),
    )
    .get();
  if (!prod) throw notFound();

  let variantId: number | null = null;
  if (input.variantId) {
    const variant = db
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(
        and(
          eq(productVariants.id, input.variantId),
          eq(productVariants.productId, input.productId),
          eq(productVariants.isActive, true),
        ),
      )
      .get();
    if (variant) variantId = variant.id;
  }

  db.transaction((tx) => {
    const existing = tx
      .select({ productId: wishlistItems.productId })
      .from(wishlistItems)
      .where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.productId, input.productId)))
      .get();

    if (existing) {
      if (variantId !== null) {
        tx.update(wishlistItems)
          .set({ variantId })
          .where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.productId, input.productId)))
          .run();
      }
      return;
    }

    const currentCount =
      tx.select({ n: count() }).from(wishlistItems).where(eq(wishlistItems.userId, userId)).get()?.n ?? 0;
    if (currentCount >= WISHLIST_MAX_ITEMS) {
      throw new AppError(422, "WISHLIST_LIMIT", `You can save up to ${WISHLIST_MAX_ITEMS} items in your wishlist.`);
    }

    tx.insert(wishlistItems)
      .values({ userId, productId: input.productId, variantId, createdAt: now })
      .run();
  });

  return listCustomerWishlist(db, userId, now);
}

export function removeFromCustomerWishlist(db: DB, userId: string, productId: number): WishlistItemDTO[] {
  db.delete(wishlistItems)
    .where(and(eq(wishlistItems.userId, userId), eq(wishlistItems.productId, productId)))
    .run();
  return listCustomerWishlist(db, userId);
}

export function mergeCustomerWishlist(
  db: DB,
  userId: string,
  input: WishlistMergeInput,
  now = Date.now(),
): WishlistItemDTO[] {
  if (input.items.length === 0) {
    return listCustomerWishlist(db, userId, now);
  }

  const cats = loadActiveCategories(db);
  if (cats.activeIds.length === 0) {
    return listCustomerWishlist(db, userId, now);
  }

  const candidateIds = Array.from(new Set(input.items.map((i) => i.productId)));
  const validProducts = new Set(
    db
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          inArray(products.id, candidateIds),
          eq(products.status, "published"),
          isNull(products.deletedAt),
          inArray(products.categoryId, cats.activeIds),
        ),
      )
      .all()
      .map((p) => p.id),
  );

  const variantIds = Array.from(
    new Set(input.items.flatMap((i) => (i.variantId ? [i.variantId] : []))),
  );
  const variantProductMap = new Map<number, number>();
  if (variantIds.length > 0) {
    for (const v of db
      .select({ id: productVariants.id, productId: productVariants.productId })
      .from(productVariants)
      .where(and(inArray(productVariants.id, variantIds), eq(productVariants.isActive, true)))
      .all()) {
      variantProductMap.set(v.id, v.productId);
    }
  }

  db.transaction((tx) => {
    const existingRows = tx
      .select({ productId: wishlistItems.productId })
      .from(wishlistItems)
      .where(eq(wishlistItems.userId, userId))
      .all();
    const existingSet = new Set(existingRows.map((r) => r.productId));
    let slotsLeft = Math.max(0, WISHLIST_MAX_ITEMS - existingSet.size);

    for (const item of input.items) {
      if (slotsLeft <= 0) break;
      if (!validProducts.has(item.productId) || existingSet.has(item.productId)) continue;
      const validVariantId =
        item.variantId && variantProductMap.get(item.variantId) === item.productId ? item.variantId : null;
      tx.insert(wishlistItems)
        .values({
          userId,
          productId: item.productId,
          variantId: validVariantId,
          createdAt: item.addedAt ?? now,
        })
        .onConflictDoNothing()
        .run();
      existingSet.add(item.productId);
      slotsLeft--;
    }
  });

  return listCustomerWishlist(db, userId, now);
}
