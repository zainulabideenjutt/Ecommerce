"use client";

import * as React from "react";
import Link from "next/link";
import { useStoreSession } from "@/components/store/store-session-context";
import { routes } from "./links";

/**
 * Where "My orders" goes: the account's order history when signed in, otherwise the guest
 * orders saved on this device (FR-6.3, FR-8.1).
 * Uses StoreSessionProvider so the footer/menu never pulls in `better-auth/react`.
 */
export function useMyOrdersHref(): string {
  const { userId } = useStoreSession();
  return userId ? routes.accountOrders : routes.recentOrders;
}

/** A "My orders" link for server components (e.g. the footer). */
export function MyOrdersLink(props: Omit<React.ComponentProps<typeof Link>, "href">) {
  const href = useMyOrdersHref();
  return <Link href={href} prefetch={false} {...props} />;
}
