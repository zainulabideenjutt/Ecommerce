import Link from "next/link";
import ShieldAlert from "lucide-react/icons/shield-alert";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { t } from "@/i18n";
import type { StaffUser } from "@/server/auth/middleware";
import { ThemeToggle } from "@/components/theme-toggle";
import { AppSidebar } from "./app-sidebar";

// Admin layout (shadcn sidebar). On phones the sidebar opens as a sheet from the menu button.
export function AdminShell({ staff, children }: { staff: StaffUser; children: ReactNode }) {
  return (
    <SidebarProvider>
      <AppSidebar name={staff.name} email={staff.email} role={staff.role} />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur supports-backdrop-filter:bg-background/80">
          <SidebarTrigger aria-label={t("admin.toggleMenu")} className="-ml-1.5" />
          <Separator orientation="vertical" className="mr-1 data-vertical:h-4 data-vertical:self-center" />
          <span className="text-sm text-muted-foreground">{t("admin.headerLabel")}</span>
          <ThemeToggle className="ml-auto" />
        </header>
        {/* SidebarInset is the page's <main>; this is its content area. */}
        <div id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-8 md:py-8">
          {children}
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

export function PageHeader({ title, description, action }: { title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? <div className="mt-1 text-sm text-muted-foreground">{description}</div> : null}
      </div>
      {action ? <div className="flex shrink-0 flex-wrap gap-2">{action}</div> : null}
    </div>
  );
}

export function NoAccess() {
  return (
    <Empty className="border">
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
