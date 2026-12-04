import { createCipheriv } from "node:crypto";
import type { GatewayForm } from "@/shared/payments";
import type { EasypaisaCredentials } from "../services/payment-settings";
import {
  InvalidGatewayResponse,
  pktStamp,
  type CheckoutRequest,
  type FetchLike,
  type GatewayVerdict,
  type PaymentGateway,
  type ReturnOutcome,
} from "./types";

// Easypaisa Easypay hosted checkout. 1) The browser posts to Index.jsf with merchantHashedReq
// (AES-ECB with the hash key over the sorted "key=value&…" request, base64). 2) Easypaisa returns
// the browser with auth_token, which goes on to Confirm.jsf. 3) The final return carries status,
// but it is NOT signed, so every result is checked server-side with the Inquire Transaction API
// before anything is marked paid (FR-P.2). Confirm the URLs against the merchant guide when going live.

const HOSTS = { sandbox: "https://easypaystg.easypaisa.com.pk", live: "https://easypay.easypaisa.com.pk" };
const PAID = new Set(["PAID"]);
const FAILED = new Set(["FAILED", "REVERSED", "EXPIRED", "DROPPED", "CANCELLED", "BLOCKED"]);

export function easypaisaHashedRequest(fields: Record<string, string>, hashKey: string): string {
  const plain = Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("&");
  const key = Buffer.from(hashKey, "utf8");
  if (![16, 24, 32].includes(key.length)) throw new Error("Easypaisa hash key must be 16, 24 or 32 characters");
  const cipher = createCipheriv(`aes-${key.length * 8}-ecb`, key, null);
  return Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]).toString("base64");
}

/** Easypaisa wants rupees with a decimal point: 449900 paisa → "4499.0". */
export function easypaisaAmount(paisa: number): string {
  return (paisa / 100).toFixed(paisa % 10 === 0 ? 1 : 2);
}

export class EasypaisaGateway implements PaymentGateway {
  readonly id = "easypaisa" as const;
  constructor(
    private readonly creds: EasypaisaCredentials,
    private readonly fetchFn: FetchLike = (url, init) => fetch(url, init),
  ) {}

  private get host() {
    return this.creds.sandbox ? HOSTS.sandbox : HOSTS.live;
  }

  createCheckout(req: CheckoutRequest): GatewayForm {
    const signed: Record<string, string> = {
      amount: easypaisaAmount(req.amountPaisa),
      autoRedirect: "1",
      emailAddr: req.email ?? "",
      expiryDate: pktStamp(req.expiresAt, " "),
      mobileNum: req.phone.replace(/^\+92/, "0"),
      orderRefNum: req.ref,
      postBackURL: req.returnUrl,
      storeId: this.creds.storeId,
    };
    return {
      action: `${this.host}/easypay/Index.jsf`,
      fields: { ...signed, merchantHashedReq: easypaisaHashedRequest(signed, this.creds.hashKey) },
    };
  }

  /** Server-side verification: ask Easypaisa for the transaction's real state. */
  async inquire(ref: string): Promise<GatewayVerdict> {
    let res: Response;
    try {
      res = await this.fetchFn(`${this.host}/easypay-service/rest/v4/inquire-transaction`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Credentials: Buffer.from(`${this.creds.username}:${this.creds.password}`).toString("base64"),
        },
        body: JSON.stringify({ orderId: ref, storeId: this.creds.storeId, accountNum: this.creds.accountNum }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      // Network trouble isn't a verdict: keep the order unpaid and let the next return/IPN retry.
      return { ref, status: "pending", amountPaisa: null, gatewayMessage: null, raw: { inquiry: "unreachable" } };
    }
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !body) {
      return { ref, status: "pending", amountPaisa: null, gatewayMessage: null, raw: { inquiry: `http ${res.status}` } };
    }
    if (String(body.orderId ?? ref) !== ref) throw new InvalidGatewayResponse("Easypaisa inquiry returned another order");
    const state = String(body.transactionStatus ?? "").toUpperCase();
    const amount = Number(body.transactionAmount);
    const ok = String(body.responseCode ?? "") === "0000";
    return {
      ref,
      status: ok && PAID.has(state) ? "paid" : FAILED.has(state) ? "failed" : "pending",
      amountPaisa: Number.isFinite(amount) ? Math.round(amount * 100) : null,
      gatewayMessage: typeof body.responseDesc === "string" ? body.responseDesc : null,
      raw: body,
    };
  }

  async handleReturn(params: Record<string, string>, returnUrl: string): Promise<ReturnOutcome> {
    if (params.auth_token) {
      return {
        kind: "continue",
        form: { action: `${this.host}/easypay/Confirm.jsf`, fields: { auth_token: params.auth_token, postBackURL: returnUrl } },
      };
    }
    const ref = this.claimedRef(params);
    if (!ref) throw new InvalidGatewayResponse("Easypaisa return has no order reference");
    return { kind: "verdict", verdict: await this.inquire(ref) };
  }

  async handleCallback(params: Record<string, string>): Promise<GatewayVerdict> {
    const ref = this.claimedRef(params);
    if (!ref) throw new InvalidGatewayResponse("Easypaisa notification has no order reference");
    return this.inquire(ref);
  }

  claimedRef(params: Record<string, string>): string | null {
    return params.orderRefNumber || params.orderRefNum || params.orderId || params.order_id || null;
  }
}
