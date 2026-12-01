"use client";

import Menu from "lucide-react/icons/menu";
import { useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { Drawer, DrawerTrigger, SidePanel } from "@/components/ui/drawer";
import { AdminNav, type AdminNavItem } from "./admin-nav";
import { SignOutButton } from "./sign-out-button";

export function AdminMobileMenu({ items, name, roleLabel }: { items: AdminNavItem[]; name: string; roleLabel: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Drawer side="start" open={open} onOpenChange={(next) => setOpen(next)}>
      <DrawerTrigger aria-label="Open admin menu" className={buttonClass("ghost", "icon", "-ms-2 lg:hidden")}>
        <Menu aria-hidden className="size-6" />
      </DrawerTrigger>
      <SidePanel title="Admin menu">
        <div className="flex h-full flex-col gap-6 px-3 py-4">
          <nav aria-label="Admin">
            <AdminNav items={items} onNavigate={() => setOpen(false)} />
          </nav>
          <div className="mt-auto flex flex-col gap-3 border-t border-line px-3 pt-4">
            <p className="text-sm">
              <span className="block font-medium text-ink">{name}</span>
              <span className="text-muted">{roleLabel}</span>
            </p>
            <SignOutButton className="w-full" />
          </div>
        </div>
      </SidePanel>
    </Drawer>
  );
}
