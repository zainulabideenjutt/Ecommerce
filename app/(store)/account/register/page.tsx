import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuthNextUrl } from "@/components/store/account/auth-helpers";
import { CustomerAuthView } from "@/components/store/account/customer-auth-view";
import { t } from "@/i18n";
import { getUserFromHeaders } from "@/server/auth/middleware";
import { getDb } from "@/server/db/client";
import { getPublicStoreConfig } from "@/server/services/store-config";
import { isWhatsAppOtpEnabled } from "@/server/services/whatsapp-settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("auth.tab.signUp"),
  robots: { index: false },
};

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const nextUrl = getAuthNextUrl(sp);
  const user = await getUserFromHeaders(await headers());
  if (user) {
    redirect(nextUrl);
  }
  const googleEnabled = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
  );
  const db = getDb();
  return (
    <CustomerAuthView
      initialTab="signup"
      nextUrl={nextUrl}
      googleEnabled={googleEnabled}
      storeName={getPublicStoreConfig(db).store.name}
      whatsappOtpEnabled={isWhatsAppOtpEnabled(db)}
    />
  );
}
