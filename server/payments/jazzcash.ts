import { createHmac, timingSafeEqual } from "node:crypto";
import type { GatewayForm } from "@/shared/payments";
import type { JazzCashCredentials } from "../services/payment-settings";
import {
  InvalidGatewayResponse,
  pktStamp,
  type CheckoutRequest,
  type GatewayVerdict,
  type PaymentGateway,
  type ReturnOutcome,
} from "./types";

// JazzCash Hosted Checkout ("page redirection", API v1.1): wallet and debit/credit card on
// JazzCash's own page. pp_SecureHash = HMAC-SHA256(key = integrity salt) of
// "<salt>&<value>&<value>…" over every non-empty pp_* / ppmpf_* field sorted by name.
// Confirm the URLs and codes against the merchant guide when going live.

const URLS = {
  sandbox: "https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/",
  live: "https://payments.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/",
};
const SUCCESS = new Set(["000", "121"]);
/** Voucher issued / awaiting the customer: not paid yet, not failed either. */
const PENDING = new Set(["124", "157"]);

export function jazzCashHash(fields: Record<string, string>, salt: string): string {
  const values = Object.keys(fields)
    .filter((k) => (k.startsWith("pp_") || k.startsWith("ppmpf_")) && k !== "pp_SecureHash" && fields[k] !== "")
    .sort()
    .map((k) => fields[k]);
  return createHmac("sha256", salt).update([salt, ...values].join("&"), "utf8").digest("hex").toUpperCase();
}

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a.toUpperCase());
  const y = Buffer.from(b.toUpperCase());
  return x.length === y.length && timingSafeEqual(x, y);
}

export class JazzCashGateway implements PaymentGateway {
  readonly id = "jazzcash" as const;
  constructor(private readonly creds: JazzCashCredentials) {}

  createCheckout(req: CheckoutRequest): GatewayForm {
    const fields: Record<string, string> = {
      pp_Version: "1.1",
      pp_TxnType: "", // empty: the customer picks wallet or card on JazzCash's page
      pp_Language: "EN",
      pp_MerchantID: this.creds.merchantId,
      pp_SubMerchantID: "",
      pp_Password: this.creds.password,
      pp_BankID: "",
      pp_ProductID: "",
      pp_TxnRefNo: req.ref,
      pp_Amount: String(req.amountPaisa), // paisa: Rs. 4,499 → "449900"
      pp_TxnCurrency: "PKR",
      pp_TxnDateTime: pktStamp(req.now),
      pp_BillReference: `order${req.orderNumber}`,
      pp_Description: req.description.slice(0, 100),
      pp_TxnExpiryDateTime: pktStamp(req.expiresAt),
      pp_ReturnURL: req.returnUrl,
      ppmpf_1: "",
      ppmpf_2: "",
      ppmpf_3: "",
      ppmpf_4: "",
      ppmpf_5: "",
    };
    fields.pp_SecureHash = jazzCashHash(fields, this.creds.integritySalt);
    return { action: this.creds.sandbox ? URLS.sandbox : URLS.live, fields };
  }

  private verify(params: Record<string, string>): GatewayVerdict {
    const hash = params.pp_SecureHash ?? "";
    if (!hash || !sameHash(hash, jazzCashHash(params, this.creds.integritySalt))) {
      throw new InvalidGatewayResponse("JazzCash signature mismatch");
    }
    const ref = params.pp_TxnRefNo ?? "";
    if (!ref) throw new InvalidGatewayResponse("JazzCash response has no reference");
    if (params.pp_MerchantID && params.pp_MerchantID !== this.creds.merchantId) {
      throw new InvalidGatewayResponse("JazzCash response for another merchant");
    }
    const code = params.pp_ResponseCode ?? "";
    const amount = Number(params.pp_Amount);
    return {
      ref,
      status: SUCCESS.has(code) ? "paid" : PENDING.has(code) ? "pending" : "failed",
      amountPaisa: Number.isInteger(amount) ? amount : null,
      gatewayMessage: params.pp_ResponseMessage || null,
      raw: Object.fromEntries(Object.entries(params).filter(([k]) => k !== "pp_Password")),
    };
  }

  async handleReturn(params: Record<string, string>): Promise<ReturnOutcome> {
    return { kind: "verdict", verdict: this.verify(params) };
  }

  async handleCallback(params: Record<string, string>): Promise<GatewayVerdict> {
    return this.verify(params);
  }

  claimedRef(params: Record<string, string>): string | null {
    return params.pp_TxnRefNo || null;
  }
}
