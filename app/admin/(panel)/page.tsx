import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/admin-shell";
import { requireStaffPage } from "@/server/auth/page";

export const metadata: Metadata = { title: "Dashboard" };

// Sales cards, pending orders and low stock arrive with the dashboard in Phase 9.
export default async function AdminDashboardPage() {
  const staff = await requireStaffPage();
  const firstName = staff.name.split(" ")[0];
  return (
    <>
      <PageHeader title={`Welcome, ${firstName}`} description="Here's where you'll manage Zain Wear." />
      <div className="grid gap-4 sm:grid-cols-2">
        <section className="rounded-2xl border border-line bg-white p-6">
          <h2 className="font-sans text-lg font-semibold text-ink">Orders and products</h2>
          <p className="mt-2 text-[0.9375rem] text-muted">
            Product management and order processing are being built next. They'll appear in the menu as soon as they're ready.
          </p>
        </section>
        {staff.role === "admin" ? (
          <section className="rounded-2xl border border-line bg-white p-6">
            <h2 className="font-sans text-lg font-semibold text-ink">Your team</h2>
            <p className="mt-2 text-[0.9375rem] text-muted">Add staff who process orders, and see who changed what.</p>
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1">
              <Link href="/admin/users" className="inline-flex min-h-11 items-center font-medium text-ink underline underline-offset-4">
                Manage team
              </Link>
              <Link href="/admin/activity" className="inline-flex min-h-11 items-center font-medium text-ink underline underline-offset-4">
                View activity log
              </Link>
            </div>
          </section>
        ) : null}
      </div>
    </>
  );
}
