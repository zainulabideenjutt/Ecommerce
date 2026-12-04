import type { GatewayForm, OnlinePaymentMethod } from "@/shared/payments";

// FR-P.4: one interface, one class per gateway. Gateways never touch the database: the payments
// service records attempts and applies verdicts (server/services/payments.ts).

export interface CheckoutRequest {
  /** Our unique reference for this attempt (payments.gateway_ref). */
  ref: string;
  amountPaisa: number;
  orderNumber: string;
  description: string;
  phone: string;
  email: string | null;
  /** Absolute URL the gateway sends the customer back to. */
  returnUrl: string;
  now: number;
  expiresAt: number;
}

/** A gateway result that passed server-side verification (FR-P.2). */
export interface GatewayVerdict {
  ref: string;
  status: "paid" | "failed" | "pending";
  /** Amount the gateway says was charged, in paisa; null when it doesn't say. */
  amountPaisa: number | null;
  gatewayMessage: string | null;
  raw: Record<string, unknown>;
}

export type ReturnOutcome =
  /** Another browser hop is needed (Easypaisa's Confirm step). */
  | { kind: "continue"; form: GatewayForm }
  | { kind: "verdict"; verdict: GatewayVerdict };

export interface PaymentGateway {
  readonly id: OnlinePaymentMethod;
  /** The hosted-page form the customer's browser posts to (NFR-8). */
  createCheckout(req: CheckoutRequest): GatewayForm;
  /** Browser return. Throws InvalidGatewayResponse when it can't be verified. */
  handleReturn(params: Record<string, string>, returnUrl: string): Promise<ReturnOutcome>;
  /** Server-to-server notification (IPN). Throws InvalidGatewayResponse when it can't be verified. */
  handleCallback(params: Record<string, string>): Promise<GatewayVerdict>;
  /** The reference a (possibly forged) request claims, used only to find the order to redirect to. */
  claimedRef(params: Record<string, string>): string | null;
}

/** Signature or inquiry check failed: the request must not change any state. */
export class InvalidGatewayResponse extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidGatewayResponse";
  }
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

const PKT_OFFSET_MS = 5 * 60 * 60 * 1000; // Asia/Karachi, no DST

/** yyyyMMddHHmmss in Pakistan time, or with a separator between date and time. */
export function pktStamp(ms: number, sep = ""): string {
  const d = new Date(ms + PKT_OFFSET_MS);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${sep}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}
