"use client";

import { Toast, ToastAction, ToastClose, ToastDescription, ToastRegion, ToastTitle, toast } from "@ui-sdk/react/toast";
import X from "lucide-react/icons/x";

export { toast };

// Mounted once in the root layout; call toast("…") / toast.success("…") from event handlers.
export function Toaster() {
  return (
    <ToastRegion toaster={toast} aria-label="Notifications">
      {() => (
        <Toast className="flex items-start gap-3 rounded-(--radius-control) border border-line bg-white p-4 text-ink shadow-[0_16px_40px_-16px_rgb(22_26_46/0.45)] data-[type=error]:border-sale data-[type=success]:border-primary">
          <div className="min-w-0 flex-1">
            <ToastTitle className="text-[0.9375rem] font-semibold" />
            <ToastDescription className="mt-0.5 text-sm text-muted" />
          </div>
          <ToastAction className="min-h-9 shrink-0 rounded-md px-3 text-sm font-semibold text-primary hover:bg-primary-soft" />
          <ToastClose
            aria-label="Dismiss"
            className="-me-1.5 -mt-1.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-ink"
          >
            <X aria-hidden className="size-4" />
          </ToastClose>
        </Toast>
      )}
    </ToastRegion>
  );
}
