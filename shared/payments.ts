import { z } from "zod";

// Update semantics for write-only secrets:
// - undefined or "" -> keep existing stored secret untouched
// - non-empty string -> encrypt via AES-256-GCM and store
// - null -> clear stored secret
const secretInput = z
  .union([z.string().trim().max(512), z.null()])
  .optional()
  .transform((v) => (v === "" ? undefined : v));

export const paymentSettingsUpdateSchema = z.object({
  cod: z
    .object({
      enabled: z.boolean(),
      maxOrderValue: z.number().int().positive().nullable(),
    })
    .optional(),
  jazzcash: z
    .object({
      enabled: z.boolean(),
      sandbox: z.boolean().default(true),
      merchantId: secretInput,
      password: secretInput,
      integritySalt: secretInput,
    })
    .optional(),
  easypaisa: z
    .object({
      enabled: z.boolean(),
      sandbox: z.boolean().default(true),
      storeId: secretInput,
      hashKey: secretInput,
      accountNum: secretInput,
      username: secretInput,
      password: secretInput,
    })
    .optional(),
});
export type PaymentSettingsUpdateInput = z.input<typeof paymentSettingsUpdateSchema>;

export interface AdminPaymentSettingsDTO {
  cod: {
    enabled: boolean;
    maxOrderValue: number | null;
  };
  jazzcash: {
    enabled: boolean;
    sandbox: boolean;
    merchantIdSet: boolean;
    passwordSet: boolean;
    integritySaltSet: boolean;
    merchantIdMasked: string | null;
  };
  easypaisa: {
    enabled: boolean;
    sandbox: boolean;
    storeIdSet: boolean;
    hashKeySet: boolean;
    storeIdMasked: string | null;
    accountNumSet: boolean;
    accountNumMasked: string | null;
    usernameSet: boolean;
    passwordSet: boolean;
  };
}

// ── Storefront payment page (FR-P.1–P.3, D1) ────────────────────────────────
export const ONLINE_PAYMENT_METHODS = ["jazzcash", "easypaisa"] as const;
export type OnlinePaymentMethod = (typeof ONLINE_PAYMENT_METHODS)[number];

/** D1: unpaid online orders are cancelled this long after they are placed. */
export const UNPAID_ORDER_TTL_MS = 60 * 60 * 1000;

/** What the last gateway attempt reported; drives the pay page's banner. */
export type PaymentAttemptResult = "none" | "pending" | "failed" | "paid";

export interface PaymentMethodChoice {
  method: "jazzcash" | "easypaisa" | "cod";
  available: boolean;
  /** Why it can't be used (e.g. COD limit), shown under the disabled option. */
  reason: string | null;
}

/** GET /api/checkout/orders/:number/pay (guest token or owner). */
export interface PaymentPageState {
  /** Online, unpaid and still pending: the customer can pay, retry or switch to COD. */
  canPay: boolean;
  /** When the order is auto-cancelled if still unpaid (D1); null once paid or not online. */
  expiresAt: number | null;
  lastAttempt: PaymentAttemptResult;
  /** Cancelled by the 60-minute unpaid expiry (D1), not by the customer or staff. */
  expired: boolean;
  /** Gateway message from the last failed attempt, if any. */
  lastAttemptMessage: string | null;
  choices: PaymentMethodChoice[];
}

/** POST /api/checkout/orders/:number/pay: pay online (again) or switch to COD (FR-P.3). */
export const payOrderRequestSchema = z.object({
  method: z.enum(["jazzcash", "easypaisa", "cod"], { message: "Choose how you want to pay." }),
});
export type PayOrderRequestInput = z.input<typeof payOrderRequestSchema>;

/** A form the browser posts to the gateway's hosted page (NFR-8: no card data touches our server). */
export interface GatewayForm {
  action: string;
  fields: Record<string, string>;
}

export type PayOrderResult = { kind: "redirect"; form: GatewayForm } | { kind: "cod" };
