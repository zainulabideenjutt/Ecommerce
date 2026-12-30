"use client";

import * as React from "react";
import Moon from "lucide-react/icons/moon";
import Sun from "lucide-react/icons/sun";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/store";
import { cn } from "@/lib/utils";

const LazyThemeToggleMenu = React.lazy(() =>
  import("./theme-toggle-menu").then((m) => ({ default: m.ThemeToggleMenu })),
);

// Light / dark / system switch (shadcn "mode toggle"). Defers Radix DropdownMenu until the visitor
// interacts so the storefront shell stays lean on first load.
export function ThemeToggle({ className }: { className?: string }) {
  const [mounted, setMounted] = React.useState(false);
  const [open, setOpen] = React.useState(false);

  const preload = () => {
    void import("./theme-toggle-menu");
  };

  if (!mounted) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t("theme.change")}
        aria-haspopup="menu"
        aria-expanded={false}
        onPointerEnter={preload}
        onFocus={preload}
        onClick={() => {
          setMounted(true);
          setOpen(true);
        }}
        className={cn("relative", className)}
      >
        <Moon aria-hidden className="size-5 scale-100 rotate-0 transition-transform dark:scale-0 dark:-rotate-90" />
        <Sun aria-hidden className="absolute size-5 scale-0 rotate-90 transition-transform dark:scale-100 dark:rotate-0" />
      </Button>
    );
  }

  return (
    <React.Suspense
      fallback={
        <Button type="button" variant="ghost" size="icon" aria-label={t("theme.change")} className={cn("relative", className)}>
          <Moon aria-hidden className="size-5 scale-100 rotate-0 transition-transform dark:scale-0 dark:-rotate-90" />
          <Sun aria-hidden className="absolute size-5 scale-0 rotate-90 transition-transform dark:scale-100 dark:rotate-0" />
        </Button>
      }
    >
      <LazyThemeToggleMenu className={className} open={open} onOpenChange={setOpen} />
    </React.Suspense>
  );
}
