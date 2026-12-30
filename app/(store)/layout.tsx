import { StoreShell } from "@/components/store/store-shell";

// Settings and categories can change at any time from admin, so the shell is rendered per request.
export const dynamic = "force-dynamic";

export default function StoreLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <StoreShell>{children}</StoreShell>;
}
