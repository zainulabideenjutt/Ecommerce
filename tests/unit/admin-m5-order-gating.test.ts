import { describe, expect, it } from "vitest";
import { getOrderDetailCapabilities, getOrderListRowActions } from "@/components/admin/orders/order-gating";
import { ADMIN_STATUS_TARGETS } from "@/shared/admin-orders";
import { ORDER_STATUSES, ORDER_TRANSITIONS, type OrderStatus } from "@/shared/orders";

describe("M5 Order Status Gating (FR-A3.2, FR-R.3)", () => {
  describe("getOrderListRowActions", () => {
    it("shows Confirm ONLY on pending_confirmation across all 8 statuses", () => {
      for (const status of ORDER_STATUSES) {
        const actions = getOrderListRowActions(status);
        expect(actions.showConfirm).toBe(status === "pending_confirmation");
        expect(actions.showView).toBe(true);
      }
    });

    it("shows Call only on pending_confirmation, and Track+WhatsApp on confirmed/packed/shipped", () => {
      const activeFulfillment: OrderStatus[] = ["confirmed", "packed", "shipped"];
      const terminal: OrderStatus[] = ["delivered", "returned", "refunded", "cancelled"];

      const pending = getOrderListRowActions("pending_confirmation");
      expect(pending).toEqual({
        showConfirm: true,
        showCall: true,
        showWhatsApp: true,
        showTrack: false,
        showView: true,
      });

      for (const status of activeFulfillment) {
        expect(getOrderListRowActions(status)).toEqual({
          showConfirm: false,
          showCall: false,
          showWhatsApp: true,
          showTrack: true,
          showView: true,
        });
      }

      for (const status of terminal) {
        expect(getOrderListRowActions(status)).toEqual({
          showConfirm: false,
          showCall: false,
          showWhatsApp: false,
          showTrack: false,
          showView: true,
        });
      }
    });
  });

  describe("getOrderDetailCapabilities", () => {
    it("matches ORDER_TRANSITIONS for nextStatuses, canConfirm, canEdit, and canCancel", () => {
      for (const status of ORDER_STATUSES) {
        const caps = getOrderDetailCapabilities({ status, paymentStatus: "unpaid" });
        const expectedNext = ADMIN_STATUS_TARGETS.filter((t) => ORDER_TRANSITIONS[status].includes(t));
        const isPreShip = status === "pending_confirmation" || status === "confirmed" || status === "packed";

        expect(caps.canConfirm).toBe(status === "pending_confirmation");
        expect(caps.canEdit).toBe(isPreShip);
        expect(caps.canCancel).toBe(isPreShip);
        expect(caps.nextStatuses).toEqual(expectedNext);
      }
    });

    it("enforces FR-R.3: Initiate refund is allowed ONLY on returned (post-received_back) orders not yet refunded", () => {
      for (const status of ORDER_STATUSES) {
        const unpaidCaps = getOrderDetailCapabilities({ status, paymentStatus: "paid" });
        expect(unpaidCaps.canInitiateRefund).toBe(status === "returned");

        const replacementAllowed = status === "returned" || status === "refunded";
        expect(unpaidCaps.canCreateReplacement).toBe(replacementAllowed);
      }

      expect(getOrderDetailCapabilities({ status: "returned", paymentStatus: "refunded" }).canInitiateRefund).toBe(false);
    });

    it("gates courier booking and airway bill printing by fulfillment status and trackingNumber", () => {
      expect(getOrderDetailCapabilities({ status: "pending_confirmation" }).showCourierSection).toBe(false);
      expect(getOrderDetailCapabilities({ status: "cancelled" }).showCourierSection).toBe(false);

      const confirmedNoAwb = getOrderDetailCapabilities({ status: "confirmed", trackingNumber: null });
      expect(confirmedNoAwb.showCourierSection).toBe(true);
      expect(confirmedNoAwb.canBookCourier).toBe(true);
      expect(confirmedNoAwb.canPrintAwb).toBe(false);

      const shippedWithAwb = getOrderDetailCapabilities({ status: "shipped", trackingNumber: "LEP-12345" });
      expect(shippedWithAwb.showCourierSection).toBe(true);
      expect(shippedWithAwb.canBookCourier).toBe(false);
      expect(shippedWithAwb.canPrintAwb).toBe(true);
    });
  });
});
