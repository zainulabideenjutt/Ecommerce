import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { app } from "@/server/app";
import { getAuth } from "@/server/auth";
import { getDb } from "@/server/db/client";
import { jobs, user } from "@/server/db/schema";
import { getQueue } from "@/server/queue";
import { jobHandlers } from "@/server/queue/handlers";
import {
  ConsoleEmailProvider,
  ConsoleWhatsAppProvider,
  getLastDevOtp,
  getLastDevResetToken,
  setEmailProvider,
  setWhatsAppProvider,
} from "@/server/services/whatsapp";
import { ORIGIN, PASSWORD, signInRequest } from "../setup/auth";

async function signUp(body: Record<string, unknown>) {
  return app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify(body),
  });
}

describe("Customer auth: sign-up, WhatsApp OTP, password reset & ban guard", () => {
  it("registers a customer with normalized +92 phone, rejects invalid/duplicate phones, and blocks role self-elevation", async () => {
    const ok = await signUp({
      name: "Bilal Raza",
      email: "Bilal@ZainWear.test",
      password: PASSWORD,
      phoneNumber: "0300 1234567",
    });
    expect(ok.status).toBe(200);
    const data = await ok.json();
    expect(data.user).toMatchObject({
      email: "bilal@zainwear.test",
      role: "customer",
      phoneNumber: "+923001234567",
      phoneNumberVerified: false,
    });
    expect(ok.headers.getSetCookie().join(";")).toMatch(/session_token=/);

    // Duplicate phone rejected with 409 PHONE_TAKEN
    const dupPhone = await signUp({
      name: "Other User",
      email: "other@zainwear.test",
      password: PASSWORD,
      phoneNumber: "+923001234567",
    });
    expect(dupPhone.status).toBe(409);
    expect((await dupPhone.json()).error.code).toBe("PHONE_TAKEN");

    // Duplicate email rejected with 409 EMAIL_TAKEN
    const dupEmail = await signUp({
      name: "Other User",
      email: "bilal@zainwear.test",
      password: PASSWORD,
    });
    expect(dupEmail.status).toBe(409);
    expect((await dupEmail.json()).error.code).toBe("EMAIL_TAKEN");

    // Invalid phone rejected with 422 VALIDATION_ERROR
    const badPhone = await signUp({
      name: "Bad Phone",
      email: "bad@zainwear.test",
      password: PASSWORD,
      phoneNumber: "12345",
    });
    expect(badPhone.status).toBe(422);
    expect((await badPhone.json()).error.code).toBe("VALIDATION_ERROR");

    // Role elevation blocked with 403 FORBIDDEN
    const elevate = await signUp({
      name: "Evil Admin",
      email: "evil@zainwear.test",
      password: PASSWORD,
      role: "admin",
    });
    expect(elevate.status).toBe(403);
  });

  it("sends WhatsApp OTP via Queue + WhatsAppProvider and verifies +92 phone numbers", async () => {
    const wa = new ConsoleWhatsAppProvider();
    setWhatsAppProvider(wa);

    const reg = await signUp({
      name: "Ayesha Khan",
      email: "ayesha@zainwear.test",
      password: PASSWORD,
      phoneNumber: "0321-9876543",
    });
    expect(reg.status).toBe(200);
    const cookie = reg.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

    const sendRes = await app.request("/api/auth/phone-otp/send", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify({ phoneNumber: "0321 9876543" }),
    });
    expect(sendRes.status).toBe(200);
    expect(await sendRes.json()).toMatchObject({ ok: true, phoneNumber: "+923219876543", expiresIn: 300 });

    const code = getLastDevOtp("+923219876543");
    expect(code).toMatch(/^\d{6}$/);

    // Drain notify.send job and confirm ConsoleWhatsAppProvider received it
    const queued = getDb().select().from(jobs).where(eq(jobs.type, "notify.send")).all();
    expect(queued).toHaveLength(1);
    const drained = await getQueue().process(jobHandlers, { limit: 10 });
    expect(drained.succeeded).toBe(1);
    expect(wa.sent).toHaveLength(1);
    expect(wa.sent[0]!.to).toBe("+923219876543");
    expect(wa.sent[0]!.body).toContain(code!);

    // Wrong code fails
    const wrongRes = await app.request("/api/auth/phone-otp/verify", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify({ phoneNumber: "03219876543", code: "000000" }),
    });
    expect(wrongRes.status).toBeGreaterThanOrEqual(400);

    // Valid code verifies phone
    const verifyRes = await app.request("/api/auth/phone-otp/verify", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify({ phoneNumber: "03219876543", code, updatePhoneNumber: true }),
    });
    expect(verifyRes.status).toBe(200);

    const row = getDb().select().from(user).where(eq(user.email, "ayesha@zainwear.test")).get()!;
    expect(row.phoneNumber).toBe("+923219876543");
    expect(row.phoneNumberVerified).toBe(true);
  });

  it("rate-limits /api/auth/phone-otp/send after 5 attempts", async () => {
    await signUp({
      name: "Rate User",
      email: "rate@zainwear.test",
      password: PASSWORD,
      phoneNumber: "03001112233",
    });

    for (let i = 0; i < 5; i++) {
      const r = await app.request("/api/auth/phone-otp/send", {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": "10.1.1.1" },
        body: JSON.stringify({ phoneNumber: "03001112233" }),
      });
      expect(r.status).toBe(200);
    }

    const blocked = await app.request("/api/auth/phone-otp/send", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": "10.1.1.1" },
      body: JSON.stringify({ phoneNumber: "03001112233" }),
    });
    expect(blocked.status).toBe(429);
    expect((await blocked.json()).error.code).toBe("RATE_LIMITED");
  });

  it("supports email password reset via Queue and phone OTP password reset", async () => {
    const emailProv = new ConsoleEmailProvider();
    setEmailProvider(emailProv);

    const reg = await signUp({
      name: "Reset User",
      email: "reset@zainwear.test",
      password: PASSWORD,
      phoneNumber: "03331234567",
    });
    const cookie = reg.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

    // Verify phone first (needed by Better Auth phone reset if requireVerification or good practice)
    await app.request("/api/auth/phone-otp/send", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify({ phoneNumber: "03331234567" }),
    });
    const verifyCode = getLastDevOtp("+923331234567")!;
    await app.request("/api/auth/phone-otp/verify", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify({ phoneNumber: "03331234567", code: verifyCode }),
    });

    // Email reset
    const reqReset = await app.request("/api/auth/request-password-reset", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: "reset@zainwear.test", redirectTo: "/account/forgot-password" }),
    });
    expect(reqReset.status).toBe(200);
    const resetInfo = getLastDevResetToken("reset@zainwear.test");
    expect(resetInfo?.token).toBeTruthy();

    await getQueue().process(jobHandlers, { limit: 10 });
    expect(emailProv.sent.some((e) => e.to === "reset@zainwear.test")).toBe(true);

    const doReset = await app.request("/api/auth/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ newPassword: "new-password-123", token: resetInfo!.token }),
    });
    expect(doReset.status).toBe(200);
    expect((await signInRequest("reset@zainwear.test", "new-password-123")).status).toBe(200);

    // Phone OTP reset
    const reqPhoneReset = await app.request("/api/auth/phone-otp/send", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ phoneNumber: "0333 1234567", purpose: "reset" }),
    });
    expect(reqPhoneReset.status).toBe(200);
    const resetOtp = getLastDevOtp("+923331234567")!;
    expect(resetOtp).toMatch(/^\d{6}$/);

    const doPhoneReset = await app.request("/api/auth/phone-number/reset-password", {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({
        phoneNumber: "03331234567",
        otp: resetOtp,
        newPassword: "phone-reset-pass-456",
      }),
    });
    expect(doPhoneReset.status).toBe(200);
    expect((await signInRequest("reset@zainwear.test", "phone-reset-pass-456")).status).toBe(200);
  });

  it("blocks banned customers from signing in or calling /api/me", async () => {
    const reg = await signUp({
      name: "Banned User",
      email: "banned@zainwear.test",
      password: PASSWORD,
    });
    const userId = (await reg.json()).user.id as string;
    const cookie = reg.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

    const admin = await getAuth().api.createUser({
      body: { name: "Admin", email: "adm@zainwear.test", password: PASSWORD, role: "admin" },
    });
    const admRes = await signInRequest(admin.user.email);
    const admCookie = admRes.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    await getAuth().api.banUser({
      body: { userId, banReason: "Abuse" },
      headers: new Headers({ cookie: admCookie }),
    });

    expect((await signInRequest("banned@zainwear.test")).status).toBe(403);
    // banUser revokes active sessions, so the old session cookie is rejected with 401.
    expect((await app.request("/api/me", { headers: { cookie, origin: ORIGIN } })).status).toBe(401);
  });

  it("blocks raw /api/auth/admin/* HTTP routes and prevents role elevation via /api/auth/update-user", async () => {
    const reg = await signUp({
      name: "Normal Customer",
      email: "cust-sec@zainwear.test",
      password: PASSWORD,
    });
    const customerId = (await reg.json()).user.id as string;
    const customerCookie = reg.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

    // Attempt to elevate role via Better Auth's update-user endpoint.
    await app.request("/api/auth/update-user", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: customerCookie, origin: ORIGIN },
      body: JSON.stringify({ name: "Updated Name", role: "admin" }),
    });
    const afterUpdate = getDb().select().from(user).where(eq(user.id, customerId)).get();
    expect(afterUpdate?.role).toBe("customer");

    // Even an authenticated admin cannot call raw /api/auth/admin/* HTTP endpoints directly.
    const admin = await getAuth().api.createUser({
      body: { name: "Admin", email: "adm-sec@zainwear.test", password: PASSWORD, role: "admin" },
    });
    const admRes = await signInRequest(admin.user.email);
    const admCookie = admRes.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

    const rawSetRole = await app.request("/api/auth/admin/set-role", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: admCookie, origin: ORIGIN },
      body: JSON.stringify({ userId: customerId, role: "admin" }),
    });
    expect(rawSetRole.status).toBe(404);

    const rawImpersonate = await app.request("/api/auth/admin/impersonate-user", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: admCookie, origin: ORIGIN },
      body: JSON.stringify({ userId: customerId }),
    });
    expect(rawImpersonate.status).toBe(404);
  });

  it("revokes other customer sessions on password change and rate-limits /api/me/password", async () => {
    const reg = await signUp({
      name: "Session User",
      email: "sess-sec@zainwear.test",
      password: PASSWORD,
    });
    const cookie1 = reg.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

    const signIn2 = await signInRequest("sess-sec@zainwear.test");
    const cookie2 = signIn2.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

    const changeRes = await app.request("/api/me/password", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: cookie2, origin: ORIGIN },
      body: JSON.stringify({ currentPassword: PASSWORD, newPassword: "new-strong-password-999" }),
    });
    expect(changeRes.status).toBe(200);

    // Other device session (cookie1) must be revoked immediately.
    expect((await app.request("/api/me", { headers: { cookie: cookie1, origin: ORIGIN } })).status).toBe(401);
    // Current session stays active (Better Auth rotates the session token cookie when revoking others).
    const rotated = changeRes.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const activeCookie = rotated || cookie2;
    expect((await app.request("/api/me", { headers: { cookie: activeCookie, origin: ORIGIN } })).status).toBe(200);

    // 4 more attempts (total 5) allowed; 6th within window is rate-limited (429).
    for (let i = 0; i < 4; i++) {
      const res = await app.request("/api/me/password", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: activeCookie, origin: ORIGIN },
        body: JSON.stringify({ currentPassword: "wrong-password-123", newPassword: "another-password-999" }),
      });
      expect(res.status).toBe(422);
    }
    const limited = await app.request("/api/me/password", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: activeCookie, origin: ORIGIN },
      body: JSON.stringify({ currentPassword: "wrong-password-123", newPassword: "another-password-999" }),
    });
    expect(limited.status).toBe(429);
  });
});
