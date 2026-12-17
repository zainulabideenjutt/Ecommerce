import type { DB } from "../db/client";
import { getGateway } from "../payments";
import { imageSources } from "@/shared/images";
import { formatPKR } from "@/shared/money";
import { normalizePkMobile } from "@/shared/phone";
import { PAYMENT_METHODS, type PublicStoreConfig } from "@/shared/settings";
import { loadDeliveryRule } from "./delivery";
import { getSettings } from "./settings";

export interface DeliveryRule {
  chargeEnabled: boolean;
  freeAboveEnabled: boolean;
  freeAboveAmount: number | null;
  /** Cheapest and dearest city fee; null while charges are off or no zone exists. */
  fees?: { min: number; max: number } | null;
}

// The delivery rule customers see in the announcement bar and on product pages (FR-S.3). The city isn't
// known there, so different fees show as a range.
export function deliveryMessage(rule: DeliveryRule): string {
  const { fees } = rule;
  if (!rule.chargeEnabled || fees?.max === 0) return "Free delivery all over Pakistan";
  const freeOver = rule.freeAboveEnabled && rule.freeAboveAmount !== null ? formatPKR(rule.freeAboveAmount) : null;
  if (!fees) return freeOver ? `Free delivery on orders over ${freeOver}` : "Delivery all over Pakistan";
  const fee =
    fees.min === fees.max
      ? `Delivery ${formatPKR(fees.min)}`
      : fees.min === 0
        ? `Delivery up to ${formatPKR(fees.max)}`
        : `Delivery ${formatPKR(fees.min)} to ${formatPKR(fees.max)}`;
  return freeOver ? `${fee}, free over ${freeOver}` : `${fee} all over Pakistan`;
}

export function whatsappUrl(number: string | null): string | null {
  const normalized = number ? normalizePkMobile(number) : null;
  return normalized ? `https://wa.me/${normalized.slice(1)}` : null;
}

export function logoUrl(key: string | null): string | null {
  return key ? imageSources(key, "logo").src : null;
}

export function getPublicStoreConfig(db: DB): PublicStoreConfig {
  const s = getSettings(db);
  const { fees, ...delivery } = loadDeliveryRule(db);
  return {
    store: {
      name: s["store.name"],
      tagline: s["store.tagline"],
      phone: s["store.phone"],
      whatsapp: s["store.whatsapp"],
      whatsappUrl: whatsappUrl(s["store.whatsapp"]),
      whatsappGreeting: s["store.whatsapp_greeting"],
      whatsappProductMessage: s["store.whatsapp_product_message"],
      email: s["store.email"],
      address: s["store.address"],
      logoUrl: logoUrl(s["store.logo_key"]),
      currencyFormat: s["store.currency_format"],
    },
    social: {
      facebook: s["social.facebook"],
      instagram: s["social.instagram"],
      tiktok: s["social.tiktok"],
      youtube: s["social.youtube"],
    },
    analytics: { ga4Id: s["analytics.ga4_id"], metaPixelId: s["analytics.meta_pixel_id"] },
    delivery: { ...delivery, message: deliveryMessage({ ...delivery, fees }) },
    openParcelText: s["policy.open_parcel_enabled"] ? s["policy.open_parcel_text"] : "",
    // An online method shows only once its credentials are saved (FR-A6.4).
    paymentMethods: PAYMENT_METHODS.filter((m) => s[`payments.${m}.enabled`] && (m === "cod" || getGateway(db, m) !== null)),
    cod: { maxOrderValue: s["cod.max_order_value"] },
  };
}
