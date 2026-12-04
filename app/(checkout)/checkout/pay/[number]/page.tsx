import type { Metadata } from "next";
import { PayOrderPage } from "@/components/store/checkout/pay-order";
import { t } from "@/i18n";

type PayOrderProps = { params: Promise<{ number: string }> };

export async function generateMetadata({ params }: PayOrderProps): Promise<Metadata> {
  const { number } = await params;
  return {
    title: t("orders.ui.orderNumber", { number: number.slice(0, 20) }),
    robots: { index: false },
  };
}

export default async function PayOrderRoute({ params }: PayOrderProps) {
  const { number } = await params;
  return <PayOrderPage orderNumber={number} />;
}
