import ArrowRight from "lucide-react/icons/arrow-right";
import Lock from "lucide-react/icons/lock";
import ShieldCheck from "lucide-react/icons/shield-check";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import type { StaffRole } from "@/server/auth/permissions";

// FR-A8.4. Stitch screen "Customer Account Profile (Signed in as Admin)": a team account
// that opens the store's account pages is told where its own area is.

export function TeamAccountBanner({ role }: { role: StaffRole }) {
  return (
    <div
      data-testid="team-account-banner"
      className="flex flex-col justify-between gap-4 rounded-xl border border-brand/20 bg-brand-container/40 p-5 sm:flex-row sm:items-center md:p-6"
    >
      <div className="flex items-start gap-4">
        <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand">
          <ShieldCheck aria-hidden className="size-5" />
        </span>
        <div>
          <h2 className="text-sm font-semibold">
            {role === "admin" ? t("account.team.bannerAdmin") : t("account.team.bannerStaff")}
          </h2>
          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
            {role === "admin" ? t("account.team.bannerAdminBody") : t("account.team.bannerStaffBody")}
          </p>
        </div>
      </div>
      <Button asChild className="min-h-11 shrink-0 sm:min-h-9">
        <Link href="/admin">
          {t("account.team.goToAdmin")}
          <ArrowRight aria-hidden />
        </Link>
      </Button>
    </div>
  );
}

export function TeamProfileCard({ name, email, role }: { name: string; email: string; role: StaffRole }) {
  const rows = [
    { label: t("account.team.name"), value: name },
    { label: t("account.team.email"), value: email },
  ];
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{t("account.team.profileTitle")}</h1>
      <section data-testid="team-profile-card" className="max-w-2xl rounded-xl border bg-card p-6 md:p-8">
        <div className="mb-6 flex items-start gap-3.5">
          <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border bg-surface">
            <Lock aria-hidden className="size-4" />
          </span>
          <div>
            <h2 className="text-base font-semibold">{t("account.team.managedTitle")}</h2>
            <p className="mt-1 max-w-[65ch] text-sm leading-relaxed text-muted-foreground">{t("account.team.managedBody")}</p>
          </div>
        </div>
        <dl className="divide-y border-y text-sm">
          {rows.map((row) => (
            <div key={row.label} className="flex flex-col justify-between gap-1 py-4 sm:flex-row sm:items-center sm:gap-4">
              <dt className="font-medium text-muted-foreground">{row.label}</dt>
              <dd className="font-medium break-all">{row.value}</dd>
            </div>
          ))}
          <div className="flex flex-col justify-between gap-1 py-4 sm:flex-row sm:items-center sm:gap-4">
            <dt className="font-medium text-muted-foreground">{t("account.team.account")}</dt>
            <dd>
              <span className="inline-flex items-center rounded-full bg-brand-container px-2.5 py-0.5 text-xs font-medium text-brand-container-foreground">
                {role === "admin" ? t("admin.role.admin") : t("admin.role.staff")}
              </span>
            </dd>
          </div>
        </dl>
        <div className="mt-6">
          <Button variant="outline" asChild className="min-h-11 sm:min-h-9">
            <Link href="/admin/profile">{t("account.team.openAdminProfile")}</Link>
          </Button>
        </div>
      </section>
    </>
  );
}
