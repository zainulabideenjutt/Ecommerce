import type { Metadata } from "next";
import { AccountDashboard } from "@/components/store/account/account-dashboard";
import { requireCustomerPage } from "@/components/store/account/auth-guard";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { getCustomerProfile } from "@/server/services/customer-account";
import { isWhatsAppOtpEnabled } from "@/server/services/whatsapp-settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("account.title"),
  robots: { index: false },
};

export default async function AccountPage() {
  const user = await requireCustomerPage("/account");
  const db = getDb();
  return <AccountDashboard initialProfile={getCustomerProfile(db, user.id)} whatsappOtpEnabled={isWhatsAppOtpEnabled(db)} />;
}
