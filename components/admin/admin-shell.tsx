import Link from "next/link";
import ShieldAlert from "lucide-react/icons/shield-alert";
import UserRound from "lucide-react/icons/user-round";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { t } from "@/i18n";
import type { StaffUser } from "@/server/auth/middleware";
import { ThemeToggle } from "@/components/theme-toggle";
import { AdminHeaderBreadcrumbs } from "./admin-breadcrumbs";
import { AdminCommandSearch } from "./admin-command-search";
import { AppSidebar } from "./app-sidebar";

// Admin layout (shadcn sidebar). On phones the sidebar opens as a sheet from the menu button.
export function AdminShell({ staff, children }: { staff: StaffUser; children: ReactNode }) {
  return (
    <SidebarProvider className="admin-theme">
      <AppSidebar name={staff.name} email={staff.email} role={staff.role} permissions={staff.permissions} />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 bg-background/95 px-3 shadow-header backdrop-blur supports-backdrop-filter:bg-background/80 sm:px-4 lg:h-16 lg:px-6">
          <SidebarTrigger aria-label={t("admin.toggleMenu")} className="-ml-1 size-11 md:size-8" />
          <AdminHeaderBreadcrumbs />
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            <AdminCommandSearch role={staff.role} permissions={staff.permissions} />
            <ThemeToggle />
            <Link
              href="/admin/profile"
              aria-label={t("admin.myProfile")}
              title={staff.name}
              className="flex size-11 items-center justify-center rounded-full md:size-9"
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-primary-soft text-primary-foreground ring-brand/40 hover:ring-2">
                <UserRound aria-hidden className="size-4.5" />
              </span>
            </Link>
          </div>
        </header>
        {/* SidebarInset is the page's <main>; this is its content area. */}
        <div id="main" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-8 md:py-8">
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

export function PageHeader({
  title,
  description,
  action,
  chip,
  kicker,
}: {
  title: string;
  /** Teal uppercase line above the title. */
  kicker?: string;
  description?: ReactNode;
  action?: ReactNode;
  /** Small count pill beside the title. */
  chip?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="min-w-0">
        {kicker ? <p className="mb-1 text-xs font-semibold tracking-widest text-brand uppercase">{kicker}</p> : null}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{title}</h1>
          {typeof chip === "string" ? (
            <span className="rounded-full bg-surface-mid px-3 py-1 text-xs font-medium text-muted-foreground tabular-nums">{chip}</span>
          ) : (
            chip
          )}
        </div>
        {description ? <div className="mt-1 text-sm text-muted-foreground">{description}</div> : null}
      </div>
      {action ? <div className="flex min-w-0 flex-wrap gap-2 lg:shrink-0">{action}</div> : null}
    </div>
  );
}

export function NoAccess() {
  return (
    <Empty className="bg-surface">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ShieldAlert />
        </EmptyMedia>
        <EmptyTitle>
          <h1>{t("admin.noAccess.title")}</h1>
        </EmptyTitle>
        <EmptyDescription>{t("admin.noAccess.body")}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" asChild>
          <Link href="/admin">{t("admin.noAccess.back")}</Link>
        </Button>
      </EmptyContent>
    </Empty>
  );
}
