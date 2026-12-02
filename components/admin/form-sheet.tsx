"use client";

import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

// Add/edit forms open in a panel from the right (full width on phones), never a centred modal.
// `trigger` (a button) opens it; or control it with open/onOpenChange.
export function FormSheet({
  title,
  description,
  trigger,
  open,
  onOpenChange,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  trigger?: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      {trigger ? <SheetTrigger asChild>{trigger}</SheetTrigger> : null}
      <SheetContent
        side="right"
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn("gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-md", className)}
      >
        <SheetHeader className="border-b pe-14">
          <SheetTitle>{title}</SheetTitle>
          {description ? <SheetDescription>{description}</SheetDescription> : null}
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
