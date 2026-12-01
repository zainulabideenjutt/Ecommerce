import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import X from "lucide-react/icons/x";
import type { ComponentProps, ReactNode } from "react";
import { cx } from "./cx";

export { Dialog, DialogClose, DialogTrigger };

export function DialogPanel({
  title,
  description,
  children,
  className,
  ...props
}: Omit<ComponentProps<typeof DialogContent>, "title" | "className" | "children"> & {
  title: string;
  description?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <>
      <DialogBackdrop className="fixed inset-0 z-50 bg-ink/40 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
      <DialogContent
        {...props}
        className={cx(
          "fixed top-1/2 left-1/2 z-50 m-0 w-[min(28rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto",
          "rounded-(--radius-sheet) bg-white p-6 text-ink shadow-[0_24px_64px_-24px_rgb(22_26_46/0.5)]",
          "transition-[opacity,scale] duration-200 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0",
          className,
        )}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <DialogTitle className="font-display text-2xl">{title}</DialogTitle>
            {description ? <DialogDescription className="mt-1.5 text-muted">{description}</DialogDescription> : null}
          </div>
          <DialogClose
            aria-label="Close"
            className="-me-2 -mt-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-ink"
          >
            <X aria-hidden className="size-5" />
          </DialogClose>
        </div>
        {children}
      </DialogContent>
    </>
  );
}
