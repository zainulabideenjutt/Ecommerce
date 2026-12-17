import type { Metadata } from "next";
import { AccountProfileView } from "@/components/store/account/account-profile";
import { requireCustomerPage } from "@/components/store/account/auth-guard";
import { TeamProfileCard } from "@/components/store/account/team-account";
import { isStaffRole } from "@/server/auth/permissions";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { getCustomerProfile } from "@/server/services/customer-account";
import { isWhatsAppOtpEnabled } from "@/server/services/whatsapp-settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("account.profile.title"),
  robots: { index: false },
};

export default async function AccountProfilePage() {
  const user = await requireCustomerPage("/account/profile");
  // FR-A8.4: team accounts change their details on /admin/profile, never here.
  if (isStaffRole(user.role)) return <TeamProfileCard name={user.name} email={user.email} role={user.role} />;
  const db = getDb();
  return <AccountProfileView initialProfile={getCustomerProfile(db, user.id)} whatsappOtpEnabled={isWhatsAppOtpEnabled(db)} />;
}
