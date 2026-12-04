import type { Metadata } from "next";
import { ReturnRequestView } from "@/components/store/orders/return-request";
import { t } from "@/i18n";

type Props = { params: Promise<{ number: string }> };

export const metadata: Metadata = { title: t("returns.store.title"), robots: { index: false } };

// FR-R.4: return or exchange request for a delivered order (guest token on this device or the owner's session).
export default async function ReturnRequestRoute({ params }: Props) {
  const { number } = await params;
  return <ReturnRequestView orderNumber={number} />;
}
