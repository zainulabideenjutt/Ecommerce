import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Wordmark } from "@/components/brand/logo";
import { LoginForm } from "@/components/admin/login-form";
import { ZipVisual } from "@/components/store/home/zip-visual";
import { ThemeToggle } from "@/components/theme-toggle";
import { getStaffFromHeaders } from "@/server/auth/middleware";
import { resolveAdminRedirect } from "@/shared/safe-redirect";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

// shadcn "login" block: form on the left, brand panel on the right from 1024px.
// ?next= is the admin page that sent the visitor here (requireStaffPage); they return to it after sign-in.
export default async function AdminLoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const next = (await searchParams).next;
  const nextUrl = resolveAdminRedirect(Array.isArray(next) ? next[0] : next);
  if (await getStaffFromHeaders(await headers())) redirect(nextUrl);
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="flex flex-col gap-4 p-6 md:p-10">
        <div className="flex items-center justify-between">
          <Wordmark className="text-3xl" />
          <ThemeToggle />
        </div>
        <main className="flex flex-1 items-center justify-center">
          <div className="w-full max-w-sm">
            <div className="mb-6 flex flex-col gap-1">
              <h1 className="text-2xl font-semibold tracking-tight">Admin sign in</h1>
              <p className="text-sm text-muted-foreground">Enter your work email and password to continue.</p>
            </div>
            <LoginForm nextUrl={nextUrl} />
            <p className="mt-6 text-center text-xs text-muted-foreground">For the TotBay team only. Ask an admin if you need an account.</p>
          </div>
        </main>
      </div>
      {/* Brand panel: the zip artwork is dark in both themes, so its text stays light. */}
      <div className="relative hidden overflow-hidden lg:block">
        <ZipVisual className="absolute inset-0 size-full" />
        <div className="absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-black/80 via-black/20 to-black/40 p-10 text-white">
          <Wordmark inverse className="text-4xl" />
          <blockquote className="max-w-md space-y-2">
            <p className="text-lg leading-relaxed">Products, stock and your team, in one place. Built to work just as well on your phone.</p>
            <footer className="text-sm text-white/70">TotBay admin</footer>
          </blockquote>
        </div>
      </div>
    </div>
  );
}
