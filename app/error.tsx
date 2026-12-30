"use client";

import * as React from "react";
import Link from "next/link";
import AlertTriangle from "lucide-react/icons/alert-triangle";
import RefreshCw from "lucide-react/icons/refresh-cw";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/store";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    console.error("[AppError]", error);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60dvh] w-full max-w-md flex-col items-center justify-center gap-4 px-6 py-16 text-center">
      <div className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
        <AlertTriangle aria-hidden className="size-6" />
      </div>
      <div className="space-y-1.5">
        <h1 className="font-heading text-xl font-semibold text-foreground">{t("errors.pageTitle")}</h1>
        <p className="text-sm text-muted-foreground">{t("errors.pageBody")}</p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        <Button type="button" onClick={reset}>
          <RefreshCw aria-hidden className="size-4" />
          {t("errors.retry")}
        </Button>
        <Button asChild variant="outline">
          <Link href="/">{t("errors.goHome")}</Link>
        </Button>
      </div>
    </div>
  );
}
