import type { Metadata } from "next";
import { RecentOrders } from "@/components/store/orders/recent-orders";
import { t } from "@/i18n";

export const metadata: Metadata = {
  title: t("orders.ui.navMyOrders"),
  robots: { index: false },
};

export default function RecentOrdersRoute() {
  return <RecentOrders />;
}
