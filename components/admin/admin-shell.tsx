import Link from "next/link";
import type { ReactNode } from "react";
import { Wordmark } from "@/components/brand/logo";
import type { StaffUser } from "@/server/auth/middleware";
import { AdminMobileMenu } from "./admin-mobile-menu";
import { AdminNav, type AdminNavItem } from "./admin-nav";
import { SignOutButton } from "./sign-out-button";

const roleLabels = { admin: "Admin", staff: "Staff" } as const;

// Sections grow phase by phase (orders, products, settings…). Staff never see admin-only ones.
export function navItemsFor(role: StaffUser["role"]): AdminNavItem[] {
  const items: AdminNavItem[] = [{ href: "/admin", label: "Dashboard" }];
  if (role === "admin") {
    items.push({ href: "/admin/users", label: "Team" }, { href: "/admin/activity", label: "Activity log" });
  }
  return items;
}

// Admin layout that works on a phone (owners process orders on mobile).
export function AdminShell({ staff, children }: { staff: StaffUser; children: ReactNode }) {
  const items = navItemsFor(staff.role);
  const roleLabel = roleLabels[staff.role];
  return (
    <div className="min-h-dvh bg-surface lg:grid lg:grid-cols-[15rem_1fr]">
      <aside className="hidden border-e border-line bg-white lg:flex lg:min-h-dvh lg:flex-col lg:px-4 lg:py-6">
        <Link href="/admin" className="inline-flex min-h-11 items-center gap-2 px-3 no-underline" aria-label="Admin dashboard">
          <Wordmark className="text-[1.75rem]" />
        </Link>
        <p className="px-3 text-sm text-muted">Admin panel</p>
        <nav aria-label="Admin" className="mt-6">
          <AdminNav items={items} />
        </nav>
        <div className="mt-auto flex flex-col gap-3 border-t border-line px-3 pt-4">
          <p className="text-sm">
            <span className="block font-medium text-ink">{staff.name}</span>
            <span className="text-muted">{roleLabel}</span>
          </p>
          <SignOutButton className="w-full" />
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between gap-3 border-b border-line bg-white px-4 lg:hidden">
          <AdminMobileMenu items={items} name={staff.name} roleLabel={roleLabel} />
          <Link href="/admin" className="inline-flex min-h-11 items-center no-underline" aria-label="Admin dashboard">
            <Wordmark className="text-2xl" />
          </Link>
          <span className="min-w-11 text-end text-sm text-muted">{roleLabel}</span>
        </header>
        <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 lg:py-10">
          {children}
        </main>
      </div>
    </div>
  );
}

export function PageHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-3xl text-ink sm:text-4xl">{title}</h1>
        {description ? <p className="mt-2 text-muted">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

export function NoAccess() {
  return (
    <div className="rounded-2xl border border-line bg-white p-8">
      <h1 className="text-2xl text-ink">You don't have access to this page</h1>
      <p className="mt-2 text-muted">Only admins can open this section. Ask an admin if you need it.</p>
      <Link href="/admin" className="mt-4 inline-flex min-h-11 items-center font-medium text-ink underline underline-offset-4">
        Back to the dashboard
      </Link>
    </div>
  );
}
