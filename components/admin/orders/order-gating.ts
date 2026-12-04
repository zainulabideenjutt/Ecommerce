import { ADMIN_STATUS_TARGETS, type AdminStatusTarget } from "@/shared/admin-orders";
import { ORDER_TRANSITIONS, type OrderStatus, type PaymentStatus } from "@/shared/orders";

export const STAGE3_COURIER_UNAVAILABLE_REASON = "Available after courier/returns integration";
export const STAGE3_RETURNS_UNAVAILABLE_REASON = "Available after courier/returns integration";

export interface OrderListRowActions {
  showConfirm: boolean;
  showCall: boolean;
  showWhatsApp: boolean;
  showTrack: boolean;
  showView: boolean;
}

/**
 * Pure status-gating rules for /admin/orders list rows & mobile cards (FR-A3.2, Overrides §3):
 * - Confirm is shown ONLY on `pending_confirmation` orders.
 * - Track / WhatsApp / View are shown on `confirmed`, `packed`, and `shipped` orders.
 */
export function getOrderListRowActions(status: OrderStatus): OrderListRowActions {
  switch (status) {
    case "pending_confirmation":
      return { showConfirm: true, showCall: true, showWhatsApp: true, showTrack: false, showView: true };
    case "confirmed":
    case "packed":
    case "shipped":
      return { showConfirm: false, showCall: false, showWhatsApp: true, showTrack: true, showView: true };
    case "delivered":
    case "returned":
    case "refunded":
    case "cancelled":
      return { showConfirm: false, showCall: false, showWhatsApp: false, showTrack: false, showView: true };
  }
}

export interface OrderDetailCapabilities {
  canConfirm: boolean;
  canEdit: boolean;
  canCancel: boolean;
  nextStatuses: AdminStatusTarget[];
  showCourierSection: boolean;
  canBookCourier: boolean;
  canPrintAwb: boolean;
  showReturnSection: boolean;
  canMarkReceivedBack: boolean;
  canInitiateRefund: boolean;
  canCreateReplacement: boolean;
}

/**
 * Pure status-gating rules for /admin/orders/[id] detail workspace (FR-A3.2, FR-R.3):
 * - Edit & Cancel only before shipped (`pending_confirmation`, `confirmed`, `packed`).
 * - Initiate refund ONLY post-`returned` (`received_back`, FR-R.3) and not already refunded.
 * - Create Rs. 0 replacement order ONLY post-`returned` / `refunded`.
 */
export function getOrderDetailCapabilities(order: {
  status: OrderStatus;
  paymentStatus?: PaymentStatus;
  trackingNumber?: string | null;
}): OrderDetailCapabilities {
  const { status, paymentStatus, trackingNumber } = order;
  const allowed = ORDER_TRANSITIONS[status];
  const nextStatuses = ADMIN_STATUS_TARGETS.filter((t) => allowed.includes(t));

  const isPreShip = status === "pending_confirmation" || status === "confirmed" || status === "packed";
  const showCourierSection =
    status === "confirmed" || status === "packed" || status === "shipped" || status === "delivered";
  const showReturnSection =
    status === "shipped" || status === "delivered" || status === "returned" || status === "refunded";

  return {
    canConfirm: status === "pending_confirmation",
    canEdit: isPreShip,
    canCancel: isPreShip,
    nextStatuses,
    showCourierSection,
    canBookCourier: status === "confirmed" || status === "packed",
    canPrintAwb: showCourierSection && Boolean(trackingNumber),
    showReturnSection,
    canMarkReceivedBack: status === "shipped" || status === "delivered",
    canInitiateRefund: status === "returned" && paymentStatus !== "refunded",
    canCreateReplacement: status === "returned" || status === "refunded",
  };
}
