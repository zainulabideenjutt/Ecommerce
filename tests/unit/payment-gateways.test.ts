import { createDecipheriv, createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { easypaisaAmount, easypaisaHashedRequest, EasypaisaGateway } from "@/server/payments/easypaisa";
import { jazzCashHash, JazzCashGateway } from "@/server/payments/jazzcash";
import { InvalidGatewayResponse, pktStamp, type CheckoutRequest } from "@/server/payments/types";

// Phase 14 (FR-P.2, FR-P.4, NFR-8): each gateway class builds its hosted-page form and refuses
// anything it can't verify. No network: Easypaisa's inquiry goes through an injected fetch.

const NOW = Date.UTC(2026, 11, 4, 7, 30, 15); // 12:30:15 in Karachi
const REQ: CheckoutRequest = {
  ref: "T10234ABC",
  amountPaisa: 449_900,
  orderNumber: "10234",
  description: "Zain Wear order #10234",
  phone: "+923001234567",
  email: "ayesha@example.com",
  returnUrl: "https://zainwear.pk/api/payments/jazzcash/return",
  now: NOW,
  expiresAt: NOW + 3_600_000,
};

const jc = new JazzCashGateway({ sandbox: true, merchantId: "MC12345", password: "pass-1", integritySalt: "salt-xyz" });

/** What JazzCash posts back for our form, signed with the same salt. */
function jazzReturn(code: string, overrides: Record<string, string> = {}) {
  const fields: Record<string, string> = {
    pp_Amount: "449900",
    pp_BillReference: "order10234",
    pp_MerchantID: "MC12345",
    pp_ResponseCode: code,
    pp_ResponseMessage: code === "000" ? "Thank you for Using JazzCash, your transaction was successful." : "Transaction failed",
    pp_RetreivalReferenceNo: "260412345678",
    pp_TxnCurrency: "PKR",
    pp_TxnRefNo: REQ.ref,
    pp_TxnType: "MWALLET",
    pp_Version: "1.1",
    ...overrides,
  };
  return { ...fields, pp_SecureHash: jazzCashHash(fields, "salt-xyz") };
}

describe("JazzCash", () => {
  it("hashes salt & sorted non-empty pp_ values with HMAC-SHA256 keyed by the salt", () => {
    const fields = { pp_B: "2", pp_A: "1", pp_Empty: "", other: "ignored", ppmpf_1: "x" };
    const expected = createHmac("sha256", "s").update("s&1&2&x").digest("hex").toUpperCase();
    expect(jazzCashHash(fields, "s")).toBe(expected);
  });

  it("builds a signed hosted-checkout form with the amount in paisa and PKT timestamps", () => {
    const form = jc.createCheckout(REQ);
    expect(form.action).toBe("https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/");
    expect(form.fields).toMatchObject({
      pp_Version: "1.1",
      pp_MerchantID: "MC12345",
      pp_TxnRefNo: REQ.ref,
      pp_Amount: "449900",
      pp_TxnCurrency: "PKR",
      pp_TxnDateTime: "20261204123015",
      pp_TxnExpiryDateTime: "20261204133015",
      pp_ReturnURL: REQ.returnUrl,
    });
    expect(form.fields.pp_SecureHash).toBe(jazzCashHash(form.fields, "salt-xyz"));
    expect(new JazzCashGateway({ sandbox: false, merchantId: "M", password: "p", integritySalt: "s" }).createCheckout(REQ).action).toContain(
      "https://payments.jazzcash.com.pk/",
    );
  });

  it("maps verified return codes: 000 paid, 124 pending, anything else failed", async () => {
    const paid = await jc.handleReturn(jazzReturn("000"));
    expect(paid).toMatchObject({ kind: "verdict", verdict: { ref: REQ.ref, status: "paid", amountPaisa: 449_900 } });
    expect((await jc.handleCallback(jazzReturn("124"))).status).toBe("pending");
    const failed = await jc.handleCallback(jazzReturn("199"));
    expect(failed).toMatchObject({ status: "failed", gatewayMessage: "Transaction failed" });
  });

  it("rejects forged responses: tampered amount, missing or wrong hash, another merchant", async () => {
    const tampered = { ...jazzReturn("000"), pp_Amount: "100" };
    await expect(jc.handleCallback(tampered)).rejects.toBeInstanceOf(InvalidGatewayResponse);
    const { pp_SecureHash: _drop, ...unsigned } = jazzReturn("000");
    await expect(jc.handleCallback(unsigned)).rejects.toBeInstanceOf(InvalidGatewayResponse);
    await expect(jc.handleReturn({ ...jazzReturn("000"), pp_SecureHash: "ABC" })).rejects.toBeInstanceOf(InvalidGatewayResponse);
    await expect(jc.handleCallback(jazzReturn("000", { pp_MerchantID: "OTHER" }))).rejects.toBeInstanceOf(InvalidGatewayResponse);
    // Hash comparison ignores hex case.
    const lower = jazzReturn("000");
    expect((await jc.handleCallback({ ...lower, pp_SecureHash: lower.pp_SecureHash.toLowerCase() })).status).toBe("paid");
  });

  it("never echoes the merchant password into stored raw payloads", async () => {
    const v = await jc.handleCallback({ ...jazzReturn("000") });
    expect(JSON.stringify(v.raw)).not.toContain("pass-1");
  });
});

describe("Easypaisa", () => {
  const creds = { sandbox: true, storeId: "4321", hashKey: "0123456789ABCDEF", accountNum: "654321", username: "api-user", password: "api-pass" };

  it("formats rupees with a decimal point and dates as yyyyMMdd HHmmss (PKT)", () => {
    expect(easypaisaAmount(449_900)).toBe("4499.0");
    expect(easypaisaAmount(449_950)).toBe("4499.5");
    expect(easypaisaAmount(449_955)).toBe("4499.55");
    expect(pktStamp(NOW, " ")).toBe("20261204 123015");
  });

  it("signs the sorted request with AES-ECB using the hash key", () => {
    const form = new EasypaisaGateway(creds).createCheckout({ ...REQ, returnUrl: "https://zainwear.pk/api/payments/easypaisa/return" });
    expect(form.action).toBe("https://easypaystg.easypaisa.com.pk/easypay/Index.jsf");
    const decipher = createDecipheriv("aes-128-ecb", Buffer.from(creds.hashKey), null);
    const plain = Buffer.concat([decipher.update(Buffer.from(form.fields.merchantHashedReq!, "base64")), decipher.final()]).toString();
    expect(plain).toBe(
      "amount=4499.0&autoRedirect=1&emailAddr=ayesha@example.com&expiryDate=20261204 133015&mobileNum=03001234567&orderRefNum=T10234ABC&postBackURL=https://zainwear.pk/api/payments/easypaisa/return&storeId=4321",
    );
    expect(() => easypaisaHashedRequest({ a: "1" }, "short")).toThrow();
  });

  it("sends the auth_token on to Confirm.jsf, then trusts only the server-side inquiry", async () => {
    const fetchFn = vi.fn(async () =>
      Response.json({ responseCode: "0000", orderId: "T10234ABC", transactionStatus: "PAID", transactionAmount: 4499.0 }),
    );
    const gw = new EasypaisaGateway(creds, fetchFn);
    const step1 = await gw.handleReturn({ auth_token: "tok-1" }, "https://zainwear.pk/api/payments/easypaisa/return");
    expect(step1).toEqual({
      kind: "continue",
      form: { action: "https://easypaystg.easypaisa.com.pk/easypay/Confirm.jsf", fields: { auth_token: "tok-1", postBackURL: "https://zainwear.pk/api/payments/easypaisa/return" } },
    });
    expect(fetchFn).not.toHaveBeenCalled();

    // The browser says "failed" but Easypaisa's own record says PAID: the inquiry wins.
    const final = await gw.handleReturn({ status: "0001", desc: "failed", orderRefNumber: "T10234ABC" }, "");
    expect(final).toMatchObject({ kind: "verdict", verdict: { status: "paid", amountPaisa: 449_900 } });
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://easypaystg.easypaisa.com.pk/easypay-service/rest/v4/inquire-transaction");
    expect((init.headers as Record<string, string>).Credentials).toBe(Buffer.from("api-user:api-pass").toString("base64"));
    expect(JSON.parse(String(init.body))).toEqual({ orderId: "T10234ABC", storeId: "4321", accountNum: "654321" });
  });

  it("maps inquiry states and treats an unreachable gateway as still pending", async () => {
    const reply = (body: object) => new EasypaisaGateway(creds, async () => Response.json(body));
    expect((await reply({ responseCode: "0000", orderId: "R1", transactionStatus: "FAILED" }).inquire("R1")).status).toBe("failed");
    expect((await reply({ responseCode: "0000", orderId: "R1", transactionStatus: "PENDING" }).inquire("R1")).status).toBe("pending");
    expect((await reply({ responseCode: "0001", orderId: "R1", transactionStatus: "PAID" }).inquire("R1")).status).toBe("pending");
    await expect(reply({ responseCode: "0000", orderId: "OTHER", transactionStatus: "PAID" }).inquire("R1")).rejects.toBeInstanceOf(InvalidGatewayResponse);
    const offline = new EasypaisaGateway(creds, async () => {
      throw new Error("ECONNRESET");
    });
    expect((await offline.inquire("R1")).status).toBe("pending");
    await expect(offline.handleCallback({})).rejects.toBeInstanceOf(InvalidGatewayResponse);
  });
});
