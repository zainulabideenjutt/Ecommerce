import type { Metadata } from "next";
import { ForgotPasswordView } from "@/components/store/account/forgot-password-view";
import { t } from "@/i18n";
import { getDb } from "@/server/db/client";
import { isWhatsAppOtpEnabled } from "@/server/services/whatsapp-settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("auth.forgot.title"),
  robots: { index: false },
};

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const rawToken = sp.token;
  const token = Array.isArray(rawToken) ? (rawToken[0] ?? null) : (rawToken ?? null);
  return <ForgotPasswordView initialToken={token} whatsappOtpEnabled={isWhatsAppOtpEnabled(getDb())} />;
}
