import type { Metadata } from "next";
import { AccountDashboard } from "@/components/store/account/account-dashboard";
import { requireCustomerPage } from "@/components/store/account/auth-guard";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { getCustomerProfile } from "@/server/services/customer-account";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("account.title"),
  robots: { index: false },
};

export default async function AccountPage() {
  const user = await requireCustomerPage("/account");
  return <AccountDashboard initialProfile={getCustomerProfile(getDb(), user.id)} />;
}
