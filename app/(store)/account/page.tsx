import type { Metadata } from "next";
import Link from "next/link";
import UserRound from "lucide-react/icons/user-round";
import { buttonClass } from "@/components/ui/button";
import { t } from "@/i18n";

export const metadata: Metadata = { title: t("account.title"), robots: { index: false } };

// Placeholder until customer accounts arrive in Phase 10 (FR-7.1–7.4). Guest checkout needs no account (FR-6.1).
export default function AccountPage() {
  return (
    <section className="mx-auto max-w-xl px-4 py-16 text-center sm:py-24">
      <span className="mx-auto flex size-14 items-center justify-center rounded-full border border-primary">
        <UserRound aria-hidden className="size-6" />
      </span>
      <h1 className="mt-6 text-4xl text-ink">{t("account.title")}</h1>
      <p className="mt-4 text-lg leading-8 text-muted">{t("account.body")}</p>
      <Link href="/" className={buttonClass("primary", "lg", "mt-8")}>
        {t("account.cta")}
      </Link>
    </section>
  );
}
