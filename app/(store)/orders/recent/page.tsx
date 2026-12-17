import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { routes } from "@/components/store/links";
import { RecentOrders } from "@/components/store/orders/recent-orders";
import { t } from "@/i18n";
import { getUserFromHeaders } from "@/server/auth/middleware";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("orders.ui.navMyOrders"),
  robots: { index: false },
};

// FR-6.3: guests see the orders placed on this device. Signed-in customers have their full
// order history in the account (FR-8.1), so they are sent there instead.
export default async function RecentOrdersRoute() {
  if (await getUserFromHeaders(await headers())) redirect(routes.accountOrders);
  return <RecentOrders />;
}
