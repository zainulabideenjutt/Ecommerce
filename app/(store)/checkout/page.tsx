import type { Metadata } from "next";
import { CheckoutPage } from "@/components/store/checkout/checkout-page";
import { t } from "@/i18n";

// FR-6: guest checkout. The bag lives in the browser; totals and COD rules come from the server.
export const metadata: Metadata = {
  title: t("checkout.title"),
  robots: { index: false },
};

export default function CheckoutRoute() {
  return <CheckoutPage />;
}
