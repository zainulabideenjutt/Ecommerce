"use client";

import * as React from "react";
import { authClient } from "@/client/auth-client";
import { forgetCustomerCart, keepCartOnDevice, syncCartForUser } from "@/client/cart-store";

/** Keeps the browser cart and the signed-in customer's saved cart together (FR-5.1). Renders nothing. */
export function CartSync() {
  const { data, isPending, error } = authClient.useSession();
  const userId = data?.user?.id ?? null;
  const role = (data?.user as { role?: string | null } | undefined)?.role;
  const isStaff = role === "admin" || role === "staff";

  React.useEffect(() => {
    // An unknown session (still loading, or offline) must not empty the bag.
    if (isPending || error) return;
    if (!userId) forgetCustomerCart();
    else if (isStaff) keepCartOnDevice(userId);
    else void syncCartForUser(userId).catch(() => undefined);
  }, [userId, isStaff, isPending, error]);

  return null;
}
