import * as React from "react";
import { t } from "@/i18n";

// Sign-in, register and reset pages: the centred card inside the normal store shell, so the header,
// footer and phone tab bar stay the same as on every other page.
export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="px-4 py-8 sm:px-6 sm:py-16">
      <div className="mx-auto flex w-full max-w-[460px] flex-col gap-6">
        <div className="flex flex-col items-center gap-1.5 text-center">
          <p className="text-xs font-semibold tracking-[0.2em] text-brand uppercase">{t("auth.portalKicker")}</p>
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-foreground sm:text-[1.75rem]">{title}</h1>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>

        <div className="rounded-2xl bg-card p-5 shadow-[0_8px_40px_rgb(0_0_0/0.06)] dark:shadow-card sm:p-8 [&_[data-slot=input]]:h-11">
          {children}
        </div>
      </div>
    </div>
  );
}
