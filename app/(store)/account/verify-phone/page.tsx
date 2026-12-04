import type { Metadata } from "next";
import { headers } from "next/headers";
import { getAuthNextUrl } from "@/components/store/account/auth-helpers";
import { VerifyPhoneView } from "@/components/store/account/verify-phone-view";
import { t } from "@/i18n";
import { getUserFromHeaders } from "@/server/auth/middleware";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: t("auth.otp.title"),
  robots: { index: false },
};

export default async function VerifyPhonePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const user = await getUserFromHeaders(await headers());
  const rawPhone = sp.phone;
  const phoneParam = Array.isArray(rawPhone) ? rawPhone[0] : rawPhone;
  const rawSent = sp.sent;
  const sentParam = Array.isArray(rawSent) ? rawSent[0] : rawSent;
  const nextUrl = getAuthNextUrl(sp);

  return (
    <VerifyPhoneView
      initialPhone={phoneParam ?? user?.phoneNumber ?? null}
      isSignedIn={Boolean(user)}
      initialVerified={Boolean(user?.phoneNumberVerified)}
      initialSent={sentParam === "1"}
      nextUrl={nextUrl}
    />
  );
}
