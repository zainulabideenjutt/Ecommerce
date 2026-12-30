"use client";

import * as React from "react";
import { useCartDrawer } from "@/client/cart-drawer";

const LazyCartDrawer = React.lazy(() =>
  import("./cart-drawer").then((m) => ({ default: m.CartDrawer })),
);

/**
 * Only fetches and hydrates CartDrawer (Radix Sheet + TanStack DB + Zod) after the shopper
 * opens the bag for the first time. Stays mounted afterwards for smooth open/close transitions.
 */
export function CartDrawerLazy() {
  const { open } = useCartDrawer();
  const [mounted, setMounted] = React.useState(false);

  React.useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  if (!mounted) return null;

  return (
    <React.Suspense fallback={null}>
      <LazyCartDrawer />
    </React.Suspense>
  );
}
