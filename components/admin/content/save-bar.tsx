import Link from "next/link";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

// Sticky footer for admin forms: status/error text, Cancel and the submit button.
export function SaveBar({
  formError,
  idleText,
  cancelHref,
  submit,
}: {
  formError: string | null;
  idleText: string;
  cancelHref?: string;
  submit: ReactNode;
}) {
  return (
    <div className="sticky bottom-0 z-20 -mx-4 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur md:bottom-4 md:mx-0 md:rounded-xl md:border md:shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <p role={formError ? "alert" : undefined} className={formError ? "text-sm text-destructive" : "hidden text-sm text-muted-foreground sm:block"}>
          {formError ?? idleText}
        </p>
        <div className="ms-auto flex items-center gap-2">
          {cancelHref ? (
            <Button type="button" variant="outline" asChild>
              <Link href={cancelHref}>{t("content.ui.cancel")}</Link>
            </Button>
          ) : null}
          {submit}
        </div>
      </div>
    </div>
  );
}
