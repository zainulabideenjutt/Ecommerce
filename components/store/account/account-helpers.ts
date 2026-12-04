import { t, type MessageKey } from "@/i18n";
import type { OrderDetail, OrderStatus } from "@/shared/orders";
import type { WishlistItemDTO } from "@/shared/wishlist";

export const ORDER_PROGRESS_STEPS = [
  "pending_confirmation",
  "confirmed",
  "packed",
  "shipped",
  "delivered",
] as const;

export type OrderProgressStepStatus = (typeof ORDER_PROGRESS_STEPS)[number];

export const TERMINAL_ORDER_STATUSES = ["cancelled", "returned", "refunded"] as const;

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return (TERMINAL_ORDER_STATUSES as readonly string[]).includes(status);
}

export interface OrderTimelineStep {
  status: OrderProgressStepStatus;
  label: string;
  state: "done" | "current" | "upcoming";
  timestamp: number | null;
}

const STEP_LABEL_KEYS: Record<OrderProgressStepStatus, MessageKey> = {
  pending_confirmation: "orders.server.status.pending_confirmation",
  confirmed: "orders.server.status.confirmed",
  packed: "orders.server.status.packed",
  shipped: "orders.server.status.shipped",
  delivered: "orders.server.status.delivered",
};

export function buildOrderTimeline(
  order: Pick<OrderDetail, "status" | "history" | "createdAt">,
): { isTerminal: boolean; steps: OrderTimelineStep[] } {
  const isTerminal = isTerminalOrderStatus(order.status);
  const historyTimestamps = new Map<OrderStatus, number>();
  for (const entry of order.history) {
    if (!historyTimestamps.has(entry.toStatus)) {
      historyTimestamps.set(entry.toStatus, entry.createdAt);
    }
  }
  if (!historyTimestamps.has("pending_confirmation")) {
    historyTimestamps.set("pending_confirmation", order.createdAt);
  }

  const activeIndex = ORDER_PROGRESS_STEPS.indexOf(order.status as OrderProgressStepStatus);

  const steps: OrderTimelineStep[] = ORDER_PROGRESS_STEPS.map((step, index) => {
    const timestamp = historyTimestamps.get(step) ?? null;
    let state: OrderTimelineStep["state"] = "upcoming";
    if (isTerminal) {
      state = timestamp !== null ? "done" : "upcoming";
    } else if (activeIndex >= 0) {
      if (index < activeIndex) {
        state = "done";
      } else if (index === activeIndex) {
        state = order.status === "delivered" ? "done" : "current";
      } else {
        state = "upcoming";
      }
    }

    return {
      status: step,
      label: t(STEP_LABEL_KEYS[step]),
      state,
      timestamp,
    };
  });

  return { isTerminal, steps };
}

export type WishlistSelectionResolution =
  | { kind: "direct"; variantId: number; stock: number }
  | { kind: "choose"; href: string }
  | { kind: "outOfStock" };

export function getDefaultWishlistVariantId(item: WishlistItemDTO): number | null {
  const product = item.product;
  if (!product) return item.variantId;
  if (product.quickAdd.kind === "single") {
    return product.quickAdd.variantId;
  }
  if (product.quickAdd.kind === "options") {
    if (item.variantId) {
      const matched = product.quickAdd.options.find((opt) => opt.variantId === item.variantId && opt.stock > 0);
      if (matched) return matched.variantId;
    }
    const firstInStock = product.quickAdd.options.find((opt) => opt.stock > 0);
    return firstInStock?.variantId ?? null;
  }
  return item.variantId;
}

export function resolveWishlistSelection(
  item: WishlistItemDTO,
  selectedVariantId?: number | null,
): WishlistSelectionResolution {
  const product = item.product;
  if (!product || !product.inStock) {
    return { kind: "outOfStock" };
  }

  const href = `/${product.category.slug}/${product.slug}`;

  if (product.quickAdd.kind === "single") {
    if (product.quickAdd.stock > 0) {
      return { kind: "direct", variantId: product.quickAdd.variantId, stock: product.quickAdd.stock };
    }
    return { kind: "outOfStock" };
  }

  if (product.quickAdd.kind === "options") {
    const preferred = selectedVariantId ?? item.variantId;
    const matched = preferred
      ? product.quickAdd.options.find((opt) => opt.variantId === preferred && opt.stock > 0)
      : undefined;
    const target = matched ?? product.quickAdd.options.find((opt) => opt.stock > 0);
    if (!target) {
      return { kind: "outOfStock" };
    }
    return { kind: "direct", variantId: target.variantId, stock: target.stock };
  }

  // `quickAdd.kind === "none"` (2+ varying attributes): direct add only when a specific variantId is saved.
  const explicitVariant = selectedVariantId ?? item.variantId;
  if (explicitVariant && explicitVariant > 0) {
    return { kind: "direct", variantId: explicitVariant, stock: product.totalStock };
  }
  return { kind: "choose", href };
}

export interface MovableWishlistItem {
  productId: number;
  productName: string;
  variantId: number;
  stock: number;
}

export function collectMovableItems(
  items: WishlistItemDTO[],
  selectedByProduct: Record<number, number | null | undefined> = {},
): MovableWishlistItem[] {
  const out: MovableWishlistItem[] = [];
  for (const item of items) {
    if (!item.product) continue;
    const resolution = resolveWishlistSelection(item, selectedByProduct[item.productId]);
    if (resolution.kind === "direct") {
      out.push({
        productId: item.productId,
        productName: item.product.name,
        variantId: resolution.variantId,
        stock: resolution.stock,
      });
    }
  }
  return out;
}
