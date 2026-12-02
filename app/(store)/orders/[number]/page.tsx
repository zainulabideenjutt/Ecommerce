import type { Metadata } from "next";
import { OrderDetailView } from "@/components/store/orders/order-detail";
import { t } from "@/i18n";

type OrderPageProps = { params: Promise<{ number: string }> };

export async function generateMetadata({ params }: OrderPageProps): Promise<Metadata> {
  const { number } = await params;
  return {
    title: t("orders.ui.orderNumber", { number: number.slice(0, 20) }),
    robots: { index: false },
  };
}

// The order is fetched in the browser with the guest token saved on this device (FR-6.3).
export default async function OrderDetailRoute({ params }: OrderPageProps) {
  const { number } = await params;
  return <OrderDetailView orderNumber={number} />;
}
