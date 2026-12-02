import type { Metadata } from "next";
import { OrderReceived } from "@/components/store/orders/order-received";
import { t } from "@/i18n";

export const metadata: Metadata = {
  title: t("orders.ui.received.heading"),
  robots: { index: false },
};

export default async function OrderReceivedRoute({ params }: { params: Promise<{ number: string }> }) {
  const { number } = await params;
  return <OrderReceived orderNumber={number} />;
}
