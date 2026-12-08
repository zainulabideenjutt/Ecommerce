import type { Metadata } from "next";
import { AccountAddressesView } from "@/components/store/account/account-addresses";
import { requireCustomerPage } from "@/components/store/account/auth-guard";
import { t } from "@/i18n";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("account.addresses.title"),
  robots: { index: false },
};

export default async function AccountAddressesPage() {
  await requireCustomerPage("/account/addresses");
  return <AccountAddressesView />;
}
