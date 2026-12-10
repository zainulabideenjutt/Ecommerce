import type { DB } from "../db/client";
import { getGateway } from "../payments";
import { imageSources } from "@/shared/images";
import { formatPKR } from "@/shared/money";
import { normalizePkMobile } from "@/shared/phone";
import { PAYMENT_METHODS, type PublicStoreConfig } from "@/shared/settings";
import { getSettings } from "./settings";

// The delivery rule customers see (FR-S.3). Fees per city arrive with zones in Phase 13.
export function deliveryMessage(rule: {
  chargeEnabled: boolean;
  freeAboveEnabled: boolean;
  freeAboveAmount: number | null;
}): string {
  if (!rule.chargeEnabled) return "Free delivery all over Pakistan";
  if (rule.freeAboveEnabled && rule.freeAboveAmount !== null) {
    return `Free delivery on orders over ${formatPKR(rule.freeAboveAmount)}`;
  }
  return "Delivery all over Pakistan";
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
  const delivery = {
    chargeEnabled: s["delivery.charge_enabled"],
    freeAboveEnabled: s["delivery.free_above_enabled"],
    freeAboveAmount: s["delivery.free_above_amount"],
  };
  return {
    store: {
      name: s["store.name"],
      tagline: s["store.tagline"],
      phone: s["store.phone"],
      whatsapp: s["store.whatsapp"],
      whatsappUrl: whatsappUrl(s["store.whatsapp"]),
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
    delivery: { ...delivery, message: deliveryMessage(delivery) },
    openParcelText: s["policy.open_parcel_text"],
    // An online method shows only once its credentials are saved (FR-A6.4).
    paymentMethods: PAYMENT_METHODS.filter((m) => s[`payments.${m}.enabled`] && (m === "cod" || getGateway(db, m) !== null)),
    cod: { maxOrderValue: s["cod.max_order_value"] },
  };
}
