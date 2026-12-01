import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/react/drawer";
import X from "lucide-react/icons/x";
import type { ComponentProps, ReactNode } from "react";
import { cx } from "./cx";

export { Drawer, DrawerClose, DrawerTrigger };

const backdropClass = "fixed inset-0 z-50 bg-ink/45";

// Side panel (mobile menu). The drawer owns translate and backdrop opacity.
export function SidePanel({
  title,
  hideTitle,
  children,
  className,
  ...props
}: Omit<ComponentProps<typeof DrawerContent>, "title" | "className"> & {
  title: string;
  hideTitle?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <>
      <DrawerBackdrop className={backdropClass} />
      <DrawerContent
        {...props}
        className={cx(
          "z-50 flex h-dvh w-[min(22rem,88vw)] flex-col bg-white text-ink shadow-[0_0_48px_-12px_rgb(22_26_46/0.45)] outline-none",
          className,
        )}
      >
        <div className="flex min-h-16 items-center justify-between gap-3 border-b border-line ps-5 pe-2">
          <DrawerTitle className={cx("font-display text-xl", hideTitle && "sr-only")}>{title}</DrawerTitle>
          <DrawerClose
            aria-label="Close menu"
            className="ms-auto inline-flex size-11 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-ink"
          >
            <X aria-hidden className="size-5" />
          </DrawerClose>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </DrawerContent>
    </>
  );
}

// Bottom sheet (filters on mobile, Phase 4). Long content scrolls inside it.
export function BottomSheet({
  title,
  description,
  children,
  footer,
  className,
  ...props
}: Omit<ComponentProps<typeof DrawerContent>, "title" | "className"> & {
  title: string;
  description?: ReactNode;
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <>
      <DrawerBackdrop className={backdropClass} />
      <DrawerContent
        {...props}
        className={cx(
          "z-50 flex max-h-[90dvh] w-full flex-col rounded-t-(--radius-sheet) bg-white text-ink outline-none",
          "after:absolute after:inset-x-0 after:top-full after:h-[50vh] after:bg-white",
          className,
        )}
      >
        <div aria-hidden className="mx-auto mt-2.5 h-1.5 w-10 rounded-full bg-line" />
        <div className="flex items-start justify-between gap-3 px-5 pt-3">
          <div>
            <DrawerTitle className="font-display text-xl">{title}</DrawerTitle>
            {description ? <DrawerDescription className="mt-1 text-sm text-muted">{description}</DrawerDescription> : null}
          </div>
          <DrawerClose
            aria-label="Close"
            className="-me-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface hover:text-ink"
          >
            <X aria-hidden className="size-5" />
          </DrawerClose>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? (
          <div className="border-t border-line px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>
        ) : null}
      </DrawerContent>
    </>
  );
}
