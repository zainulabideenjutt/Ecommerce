import type { Metadata } from "next";
import Link from "next/link";
import { ActivityTable } from "@/components/admin/activity-table";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { listActivity } from "@/server/services/activity-log";

export const metadata: Metadata = { title: "Activity log" };

// FR-A8.2: who did what, newest first.
export default async function ActivityPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const page = Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1);
  const { items, total, pageSize } = listActivity(getDb(), { page });
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const linkClass = "inline-flex min-h-11 items-center px-2 font-medium text-ink underline underline-offset-4";

  return (
    <>
      <PageHeader title="Activity log" description="Sign-ins and important changes by the team." />
      <ActivityTable rows={items} />
      {pages > 1 ? (
        <nav aria-label="Activity pages" className="mt-4 flex items-center justify-between text-sm">
          {page > 1 ? <Link href={`/admin/activity?page=${page - 1}`} className={linkClass}>Newer</Link> : <span />}
          <span className="text-muted">Page {page} of {pages}</span>
          {page < pages ? <Link href={`/admin/activity?page=${page + 1}`} className={linkClass}>Older</Link> : <span />}
        </nav>
      ) : null}
    </>
  );
}
