import type { Metadata } from "next";
import Link from "next/link";
import UserRound from "lucide-react/icons/user-round";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { t } from "@/i18n";

export const metadata: Metadata = { title: t("account.title"), robots: { index: false } };

// Placeholder until customer accounts arrive in Phase 10 (FR-7.1–7.4). Guest checkout needs no account (FR-6.1).
export default function AccountPage() {
  return (
    <div className="mx-auto max-w-xl px-4 py-16 sm:py-24">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <UserRound />
          </EmptyMedia>
          <EmptyTitle>
            <h1 className="text-2xl font-semibold tracking-tight">{t("account.title")}</h1>
          </EmptyTitle>
          <EmptyDescription>{t("account.body")}</EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link href="/">{t("account.cta")}</Link>
          </Button>
        </EmptyContent>
      </Empty>
    </div>
  );
}
