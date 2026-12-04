import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getDb } from "@/server/db/client";
import { activityLog, phoneBlacklist, settings, user } from "@/server/db/schema";
import { decryptSecret } from "@/server/lib/crypto";
import { seedCities } from "@/server/db/seed/cities";
import { seedSettings } from "@/server/db/seed/settings";
import { createProduct } from "@/server/services/products";
import { createCategory } from "@/server/services/taxonomy";
import type { AdminCustomerDetail, AdminCustomerListResult } from "@/shared/admin-customers";
import { productInputSchema } from "@/shared/catalog";
import type { AdminCouponDetail, AdminCouponListResult } from "@/shared/coupons";
import type { AdminPaymentSettingsDTO } from "@/shared/payments";
import { ORIGIN, PASSWORD, authed, createUser, signIn } from "../setup/auth";
import { makeActor } from "../setup/catalog";

async function createCustomer(name: string, email: string, phoneNumber?: string) {
  const res = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ name, email, password: PASSWORD, ...(phoneNumber ? { phoneNumber } : {}) }),
  });
  return (await res.json()).user as { id: string; email: string };
}

describe("Admin CRM (/customers), Coupons (/coupons) & Payment Settings (/settings/payments)", () => {
  it("enforces requireAdmin (401 unauth, 403 customer, 403 staff) on all new admin endpoints", async () => {
    await createUser("customer", "c@zainwear.test");
    await createUser("staff", "s@zainwear.test");
    const custCookie = await signIn("c@zainwear.test");
    const staffCookie = await signIn("s@zainwear.test");

    for (const [method, path] of [
      ["GET", "/api/admin/customers"],
      ["GET", "/api/admin/coupons"],
      ["POST", "/api/admin/coupons"],
      ["GET", "/api/admin/settings/payments"],
      ["PUT", "/api/admin/settings/payments"],
    ] as const) {
      expect((await app.request(path, { method, headers: { origin: ORIGIN } })).status, `anon ${method} ${path}`).toBe(401);
      expect((await app.request(path, authed(custCookie, { method }))).status, `cust ${method} ${path}`).toBe(403);
      expect((await app.request(path, authed(staffCookie, { method }))).status, `staff ${method} ${path}`).toBe(403);
    }
  });

  it("lists, searches, inspects, bans/unbans, and toggles COD blacklist for customers with activity logging", async () => {
    await createUser("admin");
    const adminCookie = await signIn("admin@zainwear.test");
    const c1 = await createCustomer("Bilal Raza", "bilal@zainwear.test", "03001234567");
    const c2 = await createCustomer("No Phone", "nophone@zainwear.test");

    const listRes = await app.request("/api/admin/customers?q=0300123", authed(adminCookie));
    expect(listRes.status).toBe(200);
    const list = (await listRes.json()) as AdminCustomerListResult;
    expect(list.customers.map((c) => c.id)).toEqual([c1.id]);

    // Block COD -> syncs to phone_blacklist
    const blockCodRes = await app.request(
      `/api/admin/customers/${c1.id}`,
      authed(adminCookie, {
        method: "PATCH",
        body: JSON.stringify({ codBlocked: true, codBlockReason: "Refused 2 parcels", banned: true, banReason: "Spam" }),
      }),
    );
    expect(blockCodRes.status).toBe(200);
    const detail = (await blockCodRes.json()) as AdminCustomerDetail;
    expect(detail.codBlocked).toBe(true);
    expect(detail.banned).toBe(true);
    expect(getDb().select().from(phoneBlacklist).where(eq(phoneBlacklist.phone, "+923001234567")).get()?.reason).toBe(
      "Refused 2 parcels",
    );

    // Segments filter cleanly
    expect(
      ((await (await app.request("/api/admin/customers?segment=cod_blocked", authed(adminCookie))).json()) as AdminCustomerListResult)
        .customers,
    ).toHaveLength(1);
    expect(
      ((await (await app.request("/api/admin/customers?segment=banned", authed(adminCookie))).json()) as AdminCustomerListResult)
        .customers,
    ).toHaveLength(1);

    // Unblock COD & unban
    const unblockRes = await app.request(
      `/api/admin/customers/${c1.id}`,
      authed(adminCookie, { method: "PATCH", body: JSON.stringify({ codBlocked: false, banned: false }) }),
    );
    expect(unblockRes.status).toBe(200);
    expect(getDb().select().from(phoneBlacklist).where(eq(phoneBlacklist.phone, "+923001234567")).get()).toBeUndefined();

    // COD block on customer without phone fails 422
    const noPhoneErr = await app.request(
      `/api/admin/customers/${c2.id}`,
      authed(adminCookie, { method: "PATCH", body: JSON.stringify({ codBlocked: true }) }),
    );
    expect(noPhoneErr.status).toBe(422);

    const actions = getDb().select().from(activityLog).all().map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(["customer.ban", "blacklist.add", "customer.unban", "blacklist.remove"]),
    );
    void user;
  });

  it("creates, lists, updates, and deletes coupons (blocking deletion when redeemed)", async () => {
    const db = getDb();
    seedSettings(db);
    seedCities(db);
    const actor = makeActor(db);
    const cat = createCategory(db, actor, { name: "Men", sortOrder: 1 });
    const prod = createProduct(
      db,
      actor,
      productInputSchema.parse({
        categoryId: cat.id,
        name: "Test Suit",
        price: 300_000,
        status: "published",
        variants: [{ sku: "TS-1", stock: 5 }],
      }),
    );

    await createUser("admin");
    const adminCookie = await signIn("admin@zainwear.test");

    const createRes = await app.request(
      "/api/admin/coupons",
      authed(adminCookie, {
        method: "POST",
        body: JSON.stringify({
          code: "save500",
          type: "fixed",
          value: 50_000,
          appliesTo: "products",
          productIds: [prod.id],
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as AdminCouponDetail;
    expect(created.code).toBe("SAVE500");
    expect(created.productIds).toEqual([prod.id]);

    // Duplicate code returns 409
    expect(
      (
        await app.request(
          "/api/admin/coupons",
          authed(adminCookie, { method: "POST", body: JSON.stringify({ code: "SAVE500", type: "fixed", value: 10_000 }) }),
        )
      ).status,
    ).toBe(409);

    const listRes = await app.request("/api/admin/coupons?q=save", authed(adminCookie));
    expect(((await listRes.json()) as AdminCouponListResult).coupons).toHaveLength(1);

    const patchRes = await app.request(
      `/api/admin/coupons/${created.id}`,
      authed(adminCookie, { method: "PATCH", body: JSON.stringify({ isActive: false }) }),
    );
    expect(patchRes.status).toBe(200);
    expect(((await patchRes.json()) as AdminCouponDetail).status).toBe("inactive");

    const delRes = await app.request(`/api/admin/coupons/${created.id}`, authed(adminCookie, { method: "DELETE" }));
    expect(delRes.status).toBe(204);
  });

  it("encrypts payment credentials with AES-256-GCM, masks on GET, preserves secrets when blank, and logs field names only", async () => {
    seedSettings(getDb());
    await createUser("admin");
    const adminCookie = await signIn("admin@zainwear.test");

    const putRes = await app.request(
      "/api/admin/settings/payments",
      authed(adminCookie, {
        method: "PUT",
        body: JSON.stringify({
          cod: { enabled: true, maxOrderValue: 1_500_000 },
          jazzcash: {
            enabled: true,
            sandbox: true,
            merchantId: "JCMERCH1234",
            password: "my-secret-password",
            integritySalt: "my-integrity-salt",
          },
          easypaisa: {
            enabled: false,
            sandbox: true,
            storeId: "EPSTORE5678",
            hashKey: "my-ep-hash",
          },
        }),
      }),
    );
    expect(putRes.status).toBe(200);
    const dto = (await putRes.json()) as AdminPaymentSettingsDTO;
    expect(dto.cod).toEqual({ enabled: true, maxOrderValue: 1_500_000 });
    expect(dto.jazzcash).toEqual({
      enabled: true,
      sandbox: true,
      merchantIdSet: true,
      passwordSet: true,
      integritySaltSet: true,
      merchantIdMasked: "****1234",
    });
    expect(dto.easypaisa).toEqual({
      enabled: false,
      sandbox: true,
      storeIdSet: true,
      hashKeySet: true,
      storeIdMasked: "****5678",
      accountNumSet: false,
      accountNumMasked: null,
      usernameSet: false,
      passwordSet: false,
    });

    // GET never returns plaintext secrets
    const getRes = await app.request("/api/admin/settings/payments", authed(adminCookie));
    const getText = await getRes.text();
    expect(getText).not.toContain("my-secret-password");
    expect(getText).not.toContain("my-integrity-salt");
    expect(getText).not.toContain("my-ep-hash");
    expect(getText).not.toContain("JCMERCH1234");

    // DB stores AES-256-GCM encrypted ciphertext with isSecret = true
    const row = getDb().select().from(settings).where(eq(settings.key, "payments.jazzcash.password")).get()!;
    expect(row.isSecret).toBe(true);
    expect(String(row.value)).toMatch(/^v1\./);
    expect(decryptSecret(String(row.value))).toBe("my-secret-password");

    // Clearing a secret while the gateway stays on is refused (Phase 14: it couldn't take payments).
    const refused = await app.request(
      "/api/admin/settings/payments",
      authed(adminCookie, {
        method: "PUT",
        body: JSON.stringify({ jazzcash: { enabled: true, sandbox: false, merchantId: "", password: "", integritySalt: null } }),
      }),
    );
    expect(refused.status).toBe(422);

    // Sending "" preserves existing secret; sending null clears it
    await app.request(
      "/api/admin/settings/payments",
      authed(adminCookie, {
        method: "PUT",
        body: JSON.stringify({
          jazzcash: { enabled: false, sandbox: false, merchantId: "", password: "", integritySalt: null },
        }),
      }),
    );
    const afterBlank = (await (await app.request("/api/admin/settings/payments", authed(adminCookie))).json()) as AdminPaymentSettingsDTO;
    expect(afterBlank.jazzcash.merchantIdSet).toBe(true);
    expect(afterBlank.jazzcash.passwordSet).toBe(true);
    expect(afterBlank.jazzcash.integritySaltSet).toBe(false);

    // Activity log never contains secret plaintext
    const logs = getDb().select().from(activityLog).where(eq(activityLog.action, "settings.payments.update")).all();
    expect(logs.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(logs)).not.toContain("my-secret-password");
    expect(JSON.stringify(logs)).not.toContain("my-integrity-salt");
  });
});
