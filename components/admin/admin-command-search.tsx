"use client";

import ArrowRight from "lucide-react/icons/arrow-right";
import Package from "lucide-react/icons/package";
import Search from "lucide-react/icons/search";
import ShoppingBag from "lucide-react/icons/shopping-bag";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { adminFetch } from "@/client/admin-api";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import type { AdminOrderListResult, AdminOrderRow } from "@/shared/admin-orders";
import { formatPKR } from "@/shared/money";
import { can, type Permission } from "@/shared/permissions";
import { getAdminCommandRoutes, type AdminRole } from "./admin-nav";

export { getAdminCommandRoutes, type AdminCommandRoute } from "./admin-nav";

interface ProductHit {
  id: number;
  name: string;
  categoryName: string;
  price: number;
  salePrice: number | null;
}

export function AdminCommandSearch({ role, permissions }: { role: AdminRole; permissions: Permission[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [orderHits, setOrderHits] = useState<AdminOrderRow[]>([]);
  const [productHits, setProductHits] = useState<ProductHit[]>([]);
  const [searching, setSearching] = useState(false);

  const routes = useMemo(() => getAdminCommandRoutes({ role, permissions }), [role, permissions]);
  const canOrders = can({ role, permissions }, "orders.view");
  const canProducts = can({ role, permissions }, "catalog.products");
  const filteredRoutes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return routes;
    return routes.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        r.group.toLowerCase().includes(q) ||
        r.keywords.toLowerCase().includes(q),
    );
  }, [query, routes]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) {
      setOrderHits([]);
      setProductHits([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const ordersReq = !canOrders
          ? Promise.resolve([] as AdminOrderRow[])
          : adminFetch<AdminOrderListResult>(`/orders?q=${encodeURIComponent(q)}&pageSize=5`)
          .then((res) => res.orders)
          .catch(() => [] as AdminOrderRow[]);
        const productsReq =
          canProducts
            ? adminFetch<{ items: ProductHit[] }>(`/products?q=${encodeURIComponent(q)}&pageSize=5`)
                .then((res) => res.items)
                .catch(() => [] as ProductHit[])
            : Promise.resolve([] as ProductHit[]);
        const [orders, products] = await Promise.all([ordersReq, productsReq]);
        if (!cancelled) {
          setOrderHits(orders);
          setProductHits(products);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, canOrders, canProducts]);

  function navigate(href: string) {
    setOpen(false);
    setQuery("");
    router.push(href);
  }

  const placeholder = canProducts ? "Search orders, products…" : "Search orders…";

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        aria-label={placeholder}
        className="hidden h-9 w-52 justify-between gap-2 px-3 text-xs font-normal text-muted-foreground md:inline-flex lg:w-64"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Search aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{placeholder}</span>
        </span>
        <kbd className="pointer-events-none shrink-0 rounded border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
          ⌘K
        </kbd>
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => setOpen(true)}
        aria-label={placeholder}
        className="size-11 shrink-0 md:hidden"
      >
        <Search aria-hidden className="size-4" />
      </Button>

      <CommandDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
        title="Admin quick search"
        description="Jump to a section or search orders"
      >
        <Command shouldFilter={false}>
          <CommandInput placeholder={placeholder} value={query} onValueChange={setQuery} />
          <CommandList>
            {searching ? (
              <p className="px-3 py-2 text-xs text-muted-foreground">Searching…</p>
            ) : null}

            {orderHits.length > 0 ? (
              <CommandGroup heading="Orders">
                {orderHits.map((o) => (
                  <CommandItem key={`order-${o.id}`} value={`order-${o.id}`} onSelect={() => navigate(`/admin/orders/${o.id}`)}>
                    <ShoppingBag aria-hidden className="size-4 text-muted-foreground" />
                    <span className="font-medium tabular-nums">{o.orderNumber}</span>
                    <span className="truncate text-muted-foreground">{o.customerName}</span>
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{formatPKR(o.grandTotal)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ) : null}

            {canProducts && productHits.length > 0 ? (
              <>
                {orderHits.length > 0 ? <CommandSeparator /> : null}
                <CommandGroup heading="Products">
                  {productHits.map((p) => (
                    <CommandItem key={`product-${p.id}`} value={`product-${p.id}`} onSelect={() => navigate(`/admin/products/${p.id}`)}>
                      <Package aria-hidden className="size-4 text-muted-foreground" />
                      <span className="truncate font-medium">{p.name}</span>
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                        {formatPKR(p.salePrice ?? p.price)}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            ) : null}

            {filteredRoutes.length > 0 ? (
              <>
                {orderHits.length > 0 || productHits.length > 0 ? <CommandSeparator /> : null}
                <CommandGroup heading="Navigation">
                  {filteredRoutes.slice(0, 10).map((route) => (
                    <CommandItem key={route.href} value={route.href} onSelect={() => navigate(route.href)}>
                      <ArrowRight aria-hidden className="size-3.5 text-muted-foreground" />
                      <span>{route.label}</span>
                      <span className="ml-auto text-xs text-muted-foreground">{route.group}</span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            ) : null}

            {!searching && orderHits.length === 0 && productHits.length === 0 && filteredRoutes.length === 0 ? (
              <CommandEmpty>No matching pages or orders.</CommandEmpty>
            ) : null}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
