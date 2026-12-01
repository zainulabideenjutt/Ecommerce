import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Wordmark } from "@/components/brand/logo";
import { LoginForm } from "@/components/admin/login-form";
import { getStaffFromHeaders } from "@/server/auth/middleware";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function AdminLoginPage() {
  if (await getStaffFromHeaders(await headers())) redirect("/admin");
  return (
    <main className="flex min-h-dvh items-center justify-center bg-surface px-4 py-12">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-white p-6 sm:p-8">
        <Wordmark className="text-4xl" />
        <h1 className="mt-6 text-2xl text-ink">Admin sign in</h1>
        <p className="mt-1 text-[0.9375rem] text-muted">For the Zain Wear team only.</p>
        <div className="mt-6">
          <LoginForm />
        </div>
      </div>
    </main>
  );
}
