import { z } from "zod";
import { CURRENCY_FORMATS, type CurrencyFormat } from "./content";
import { ga4IdSchema, metaPixelIdSchema, metaTestEventCodeSchema } from "./analytics";
import { pkMobileSchema } from "./phone";
import {
  DEFAULT_WHATSAPP_GREETING,
  DEFAULT_WHATSAPP_PRODUCT_MESSAGE,
  WHATSAPP_MESSAGES,
} from "./whatsapp";

const optionalUrl = z.url().nullable();
const optionalText = z.string().trim().min(1).nullable();

/** One message template on WhatsApp (server/services/whatsapp-settings.ts). */
const whatsappTemplateState = z.object({
  name: z.string(),
  body: z.string(),
  /** Meta's own word (APPROVED, PENDING, REJECTED…), or FAILED when it could not be created. */
  status: z.string(),
  reason: z.string().nullable(),
  /** The approved version customers get. */
  live: z.object({ name: z.string(), body: z.string() }).nullable(),
});

// Every non-secret setting, its validation and its default. Secrets (gateway keys,
// courier credentials) are added in later phases with is_secret = true.
export const settingDefinitions = {
  "store.name": { schema: z.string().trim().min(1).max(60), default: "TotBay" },
  "store.tagline": { schema: z.string().trim().max(120), default: "Creative toys, LED lamps & fun gifts for kids — delivered across Pakistan" },
  "store.phone": { schema: optionalText, default: null },
  "store.whatsapp": { schema: pkMobileSchema.nullable(), default: null },
  "store.whatsapp_greeting": { schema: z.string().trim().max(300), default: DEFAULT_WHATSAPP_GREETING },
  "store.whatsapp_product_message": { schema: z.string().trim().max(500), default: DEFAULT_WHATSAPP_PRODUCT_MESSAGE },
  "store.email": { schema: z.email().nullable(), default: null },
  "store.address": { schema: optionalText, default: null },
  /** Image pipeline base key of the uploaded store logo (shared/images.ts "logo"). */
  "store.logo_key": { schema: z.string().min(1).nullable(), default: null },
  "store.currency_format": { schema: z.enum(CURRENCY_FORMATS), default: "Rs." as CurrencyFormat },
  "social.facebook": { schema: optionalUrl, default: null },
  "social.instagram": { schema: optionalUrl, default: null },
  "social.tiktok": { schema: optionalUrl, default: null },
  "social.youtube": { schema: optionalUrl, default: null },
  // NFR-11: tracking IDs (public by nature, they appear in the page source).
  // Meta CAPI access token is stored separately as an encrypted secret row (isSecret = true).
  "analytics.ga4_id": { schema: ga4IdSchema.nullable(), default: null },
  "analytics.meta_pixel_id": { schema: metaPixelIdSchema.nullable(), default: null },
  "analytics.meta_capi_test_code": { schema: metaTestEventCodeSchema.nullable(), default: null },
  "delivery.charge_enabled": { schema: z.boolean(), default: false },
  "delivery.free_above_enabled": { schema: z.boolean(), default: false },
  "delivery.free_above_amount": { schema: z.number().int().nonnegative().nullable(), default: null },
  // FR-S.1: the zone for cities that aren't in any other zone.
  "delivery.default_zone_id": { schema: z.number().int().positive().nullable(), default: null },
  "cod.max_order_value": { schema: z.number().int().positive().nullable(), default: null },
  "policy.open_parcel_enabled": { schema: z.boolean(), default: true },
  "policy.open_parcel_text": {
    schema: z.string().trim().min(1).max(300),
    default: "Open your parcel and check it before you pay the rider.",
  },
  // FR-R.4: days after delivery a customer may ask for a return or exchange.
  "returns.window_days": { schema: z.number().int().min(0).max(90), default: 7 },
  "payments.cod.enabled": { schema: z.boolean(), default: true },
  "payments.jazzcash.enabled": { schema: z.boolean(), default: false },
  "payments.easypaisa.enabled": { schema: z.boolean(), default: false },
  // FR-10.1: WhatsApp Cloud API. The access token is a secret row, read only by whatsapp-settings.ts.
  "whatsapp.enabled": { schema: z.boolean(), default: false },
  "whatsapp.phone_number_id": { schema: z.string(), default: "" },
  "whatsapp.business_account_id": { schema: z.string(), default: "" },
  "whatsapp.connection": {
    schema: z.object({ displayPhone: z.string(), verifiedName: z.string().nullable(), checkedAt: z.number() }).nullable(),
    default: null,
  },
  "whatsapp.templates": { schema: z.partialRecord(z.enum(WHATSAPP_MESSAGES), whatsappTemplateState), default: {} },
  "tax.prices_include_tax": { schema: z.boolean(), default: true },
  // FR-A2.4: a variant at or below this stock shows as low stock.
  "inventory.low_stock_threshold": { schema: z.number().int().min(0).max(10000), default: 5 },
  "inventory.allow_backorders": { schema: z.boolean(), default: false },
  "inventory.backorder_threshold": { schema: z.number().int().min(0).max(10000), default: 10 },
  // Browser Web Push (RFC 8291/8292). Private JWK is stored separately with isSecret = true.
  "push.enabled": { schema: z.boolean(), default: true },
  "push.vapid_public_key": { schema: z.string().nullable(), default: null },
} as const satisfies Record<string, { schema: z.ZodType; default: unknown }>;

export type SettingKey = keyof typeof settingDefinitions;
export type SettingValue<K extends SettingKey> = z.output<(typeof settingDefinitions)[K]["schema"]>;
export type SettingValues = { [K in SettingKey]: SettingValue<K> };

export const settingKeys = Object.keys(settingDefinitions) as SettingKey[];

export const PAYMENT_METHODS = ["cod", "jazzcash", "easypaisa"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

// What the storefront may read (GET /api/store/config). Never includes secrets.
export interface PublicStoreConfig {
  store: {
    name: string;
    tagline: string;
    phone: string | null;
    whatsapp: string | null;
    whatsappUrl: string | null;
    whatsappGreeting: string;
    whatsappProductMessage: string;
    email: string | null;
    address: string | null;
    /** Uploaded logo (WebP), or null to show the wordmark. */
    logoUrl: string | null;
    /** Call setCurrencyFormat(this) before rendering prices (shared/money.ts). */
    currencyFormat: CurrencyFormat;
  };
  social: { facebook: string | null; instagram: string | null; tiktok: string | null; youtube: string | null };
  /** NFR-11: null = that tracker is off. */
  analytics: { ga4Id: string | null; metaPixelId: string | null };
  delivery: {
    chargeEnabled: boolean;
    freeAboveEnabled: boolean;
    freeAboveAmount: number | null;
    message: string;
  };
  openParcelText: string;
  paymentMethods: PaymentMethod[];
  cod: { maxOrderValue: number | null };
}
