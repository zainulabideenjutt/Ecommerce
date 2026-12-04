"use client";

export const COUPON_STORAGE_KEY = "zw.couponCode";

let memoryCouponCode: string | null = null;
let storageWriteFailed = false;

function session(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function normalizeCouponCode(code: string | null | undefined): string | null {
  if (!code) return null;
  const trimmed = code.trim().toUpperCase().slice(0, 64);
  return trimmed.length > 0 ? trimmed : null;
}

export function getStoredCouponCode(): string | null {
  if (!storageWriteFailed) {
    try {
      const raw = session()?.getItem(COUPON_STORAGE_KEY);
      if (raw !== undefined && raw !== null) {
        return normalizeCouponCode(raw);
      }
    } catch {
      // Fallback to in-memory coupon state if sessionStorage is unavailable.
    }
  }
  return memoryCouponCode;
}

export function setStoredCouponCode(code: string): void {
  const normalized = normalizeCouponCode(code);
  if (!normalized) {
    clearStoredCouponCode();
    return;
  }
  memoryCouponCode = normalized;
  try {
    const store = session();
    if (store) {
      store.setItem(COUPON_STORAGE_KEY, normalized);
      storageWriteFailed = false;
    }
  } catch {
    // Avoid stale sessionStorage data shadowing memoryCouponCode after QuotaExceededError.
    storageWriteFailed = true;
    try {
      session()?.removeItem(COUPON_STORAGE_KEY);
    } catch {
      // Ignore secondary cleanup failure.
    }
  }
}

export function clearStoredCouponCode(): void {
  memoryCouponCode = null;
  try {
    session()?.removeItem(COUPON_STORAGE_KEY);
    storageWriteFailed = false;
  } catch {
    storageWriteFailed = true;
  }
}
