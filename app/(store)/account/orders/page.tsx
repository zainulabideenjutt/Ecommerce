import type { Metadata } from "next";
import { AccountOrdersView } from "@/components/store/account/account-orders";
import { requireCustomerPage } from "@/components/store/account/auth-guard";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("account.orders.title"),
  robots: { index: false },
};

export default async function AccountOrdersPage() {
  await requireCustomerPage("/account/orders");
  return <AccountOrdersView />;
}
