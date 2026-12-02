import type { Metadata } from "next";
import { ActivityTable } from "@/components/admin/activity-table";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { Pager } from "@/components/admin/pager";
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

  return (
    <>
      <PageHeader title="Activity log" description="Sign-ins and important changes by the team." />
      <ActivityTable rows={items} />
      <Pager
        label="Activity pages"
        page={page}
        pages={pages}
        prev={page > 1 ? `/admin/activity?page=${page - 1}` : undefined}
        next={page < pages ? `/admin/activity?page=${page + 1}` : undefined}
        prevLabel="Newer"
        nextLabel="Older"
      />
    </>
  );
}
