"use client";

import * as React from "react";
import Menu from "lucide-react/icons/menu";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n/store";
import type { PublicStoreConfig } from "@/shared/settings";
import type { StorefrontCategory } from "@/shared/storefront";

const LazyMobileMenuSheet = React.lazy(() =>
  import("./mobile-menu-sheet").then((m) => ({ default: m.MobileMenuSheet })),
);

export function MobileMenu({
  config,
  categories = [],
}: {
  config: PublicStoreConfig;
  categories?: StorefrontCategory[];
}) {
  const [mounted, setMounted] = React.useState(false);
  const [open, setOpen] = React.useState(false);

  const preload = () => {
    void import("./mobile-menu-sheet");
  };

  if (!mounted) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t("menu.open")}
        aria-haspopup="dialog"
        aria-expanded={false}
        onPointerEnter={preload}
        onFocus={preload}
        onClick={() => {
          setMounted(true);
          setOpen(true);
        }}
        className="lg:hidden"
      >
        <Menu aria-hidden className="size-5" />
      </Button>
    );
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t("menu.open")}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="lg:hidden"
      >
        <Menu aria-hidden className="size-5" />
      </Button>
      <React.Suspense fallback={null}>
        <LazyMobileMenuSheet
          open={open}
          onOpenChange={setOpen}
          config={config}
          categories={categories}
        />
      </React.Suspense>
    </>
  );
}
