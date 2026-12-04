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
  dirty,
}: {
  /** Shows the amber unsaved dot beside the status text. */
  dirty?: boolean;
  formError: string | null;
  idleText: string;
  cancelHref?: string;
  submit: ReactNode;
}) {
  return (
    <div className="sticky bottom-0 z-20 -mx-4 bg-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-card md:bottom-4 md:mx-0 md:rounded-xl md:px-6 md:py-4">
      <div className="flex items-center justify-between gap-3">
        <p role={formError ? "alert" : undefined} className={formError ? "text-sm text-destructive" : "hidden text-sm text-muted-foreground sm:block"}>
          {!formError && dirty ? <span aria-hidden className="me-3 inline-block size-2.5 rounded-full bg-warning align-middle" /> : null}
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
