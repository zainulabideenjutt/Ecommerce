import { describe, expect, it } from "vitest";
import { deliveryMessage, whatsappUrl } from "@/server/services/store-config";
import { displayPhone, telHref } from "@/shared/phone";

describe("deliveryMessage (FR-S.3)", () => {
  it("says delivery is free while charges are off", () => {
    expect(deliveryMessage({ chargeEnabled: false, freeAboveEnabled: true, freeAboveAmount: 300000 })).toBe(
      "Free delivery all over Pakistan",
    );
  });

  it("shows the free-delivery threshold when charges are on", () => {
    expect(deliveryMessage({ chargeEnabled: true, freeAboveEnabled: true, freeAboveAmount: 300000 })).toBe(
      "Free delivery on orders over Rs. 3,000",
    );
  });

  it("falls back to a neutral line when charges are on without a threshold", () => {
    expect(deliveryMessage({ chargeEnabled: true, freeAboveEnabled: false, freeAboveAmount: 300000 })).toBe(
      "Delivery all over Pakistan",
    );
    expect(deliveryMessage({ chargeEnabled: true, freeAboveEnabled: true, freeAboveAmount: null })).toBe(
      "Delivery all over Pakistan",
    );
  });

  it("shows the zone fees, as a range when cities pay different amounts (FR-S.1)", () => {
    const rule = { chargeEnabled: true, freeAboveEnabled: true, freeAboveAmount: 600000 };
    const off = { ...rule, freeAboveEnabled: false };
    expect(deliveryMessage({ ...rule, fees: { min: 15000, max: 35000 } })).toBe("Delivery Rs. 150 to Rs. 350, free over Rs. 6,000");
    expect(deliveryMessage({ ...rule, fees: { min: 20000, max: 20000 } })).toBe("Delivery Rs. 200, free over Rs. 6,000");
    expect(deliveryMessage({ ...off, fees: { min: 0, max: 35000 } })).toBe("Delivery up to Rs. 350 all over Pakistan");
    expect(deliveryMessage({ ...off, fees: { min: 0, max: 0 } })).toBe("Free delivery all over Pakistan");
  });
});

describe("contact helpers", () => {
  it("builds wa.me links from any PK mobile format", () => {
    expect(whatsappUrl("0300 1234567")).toBe("https://wa.me/923001234567");
    expect(whatsappUrl("+923001234567")).toBe("https://wa.me/923001234567");
    expect(whatsappUrl("042 111 222 333")).toBeNull();
    expect(whatsappUrl(null)).toBeNull();
  });

  it("formats mobiles for display and leaves landlines as entered", () => {
    expect(displayPhone("0300-1234567")).toBe("+92 300 1234567");
    expect(displayPhone(" 042 111 222 333 ")).toBe("042 111 222 333");
  });

  it("builds tel: links", () => {
    expect(telHref("0300 1234567")).toBe("tel:+923001234567");
    expect(telHref("042-111-222-333")).toBe("tel:042111222333");
  });
});
