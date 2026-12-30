"use client";

import type { RecentOrderRef } from "@/shared/orders";

// Browser-side memory for guest orders (FR-6.3, FR-8.4). The server only keeps sha256(token);
// the raw token lives here so this device can open its own orders without an account.

export const RECENT_ORDERS_KEY = "zw.recentOrders";
export const RECENT_ORDERS_MAX = 20;
const CHECKOUT_ATTEMPT_KEY = "zw.checkoutAttempt";

function local(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function session(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function isRef(value: unknown): value is RecentOrderRef {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.number === "string" &&
    v.number.length > 0 &&
    v.number.length <= 20 &&
    typeof v.token === "string" &&
    v.token.length >= 16 &&
    v.token.length <= 128 &&
    typeof v.placedAt === "number" &&
    Number.isFinite(v.placedAt)
  );
}

/** Saved orders, newest first (max 20). Corrupt entries are dropped. */
export function getRecentOrders(): RecentOrderRef[] {
  try {
    const raw = local()?.getItem(RECENT_ORDERS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isRef)
      .sort((a, b) => b.placedAt - a.placedAt)
      .slice(0, RECENT_ORDERS_MAX);
  } catch {
    return [];
  }
}

function writeRecentOrders(list: RecentOrderRef[]): void {
  try {
    local()?.setItem(RECENT_ORDERS_KEY, JSON.stringify(list.slice(0, RECENT_ORDERS_MAX)));
  } catch {
    // Storage full or blocked: the order still exists; the customer can track it by number + phone.
  }
}

/** Adds or refreshes an order (same number replaces the old entry; keeps its original placedAt). */
export function saveRecentOrder(ref: RecentOrderRef): void {
  const list = getRecentOrders();
  const existing = list.find((o) => o.number === ref.number);
  const next = [
    { ...ref, placedAt: existing ? Math.min(existing.placedAt, ref.placedAt) : ref.placedAt },
    ...list.filter((o) => o.number !== ref.number),
  ].sort((a, b) => b.placedAt - a.placedAt);
  writeRecentOrders(next);
}

export function getOrderToken(orderNumber: string): string | null {
  return getRecentOrders().find((o) => o.number === orderNumber)?.token ?? null;
}

export function removeRecentOrders(numbers: string[]): void {
  if (numbers.length === 0) return;
  writeRecentOrders(getRecentOrders().filter((o) => !numbers.includes(o.number)));
}

/**
 * Idempotency key for one checkout attempt: kept in sessionStorage so a double tap or a retry
 * after a dropped connection returns the same order instead of creating a second one.
 * Cleared once the order is placed.
 */
let memoryAttemptKey: string | null = null;

function makeUuid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getCheckoutAttemptKey(): string {
  const store = session();
  let existing: string | null = null;
  try {
    existing = store?.getItem(CHECKOUT_ATTEMPT_KEY) ?? null;
  } catch {
    existing = null;
  }
  if (existing && existing.length >= 16 && existing.length <= 64) return existing;
  if (memoryAttemptKey) return memoryAttemptKey;
  const key = makeUuid();
  memoryAttemptKey = key;
  try {
    store?.setItem(CHECKOUT_ATTEMPT_KEY, key);
  } catch {
    // Blocked storage: the in-memory key still covers retries within this page view.
  }
  return key;
}

export function clearCheckoutAttemptKey(): void {
  memoryAttemptKey = null;
  try {
    session()?.removeItem(CHECKOUT_ATTEMPT_KEY);
  } catch {
    // ignore
  }
}
