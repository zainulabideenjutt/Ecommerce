"use client";

import * as React from "react";
import { useStoreSession } from "@/components/store/store-session-context";

const CART_OWNER_STORAGE_KEY = "zainwear_cart_owner_v1";

/**
 * Keeps the browser cart and the signed-in customer's saved cart together (FR-5.1).
 * Uses the server-resolved session from StoreSessionProvider so anonymous visits never load
 * Better Auth, TanStack DB, or Zod just to check an empty cart.
 */
export function CartSync() {
  const { userId, role } = useStoreSession();
  const isStaff = role === "admin" || role === "staff";

  React.useEffect(() => {
    let hasOwner = false;
    try {
      hasOwner = Boolean(window.localStorage.getItem(CART_OWNER_STORAGE_KEY));
    } catch {
      hasOwner = false;
    }
    if (!userId && !hasOwner) return;

    void import("@/client/cart-store").then(({ forgetCustomerCart, keepCartOnDevice, syncCartForUser }) => {
      if (!userId) forgetCustomerCart();
      else if (isStaff) keepCartOnDevice(userId);
      else void syncCartForUser(userId).catch(() => undefined);
    });
  }, [userId, isStaff]);

  return null;
}
