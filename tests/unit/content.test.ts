import { afterEach, describe, expect, it } from "vitest";
import { sanitizeRichText } from "@/server/lib/sanitize";
import {
  CURRENCY_FORMATS,
  cityPatchSchema,
  contactInputSchema,
  deliverySettingsPatchSchema,
  faqInputSchema,
  pageInputSchema,
  storeSettingsPatchSchema,
  SYSTEM_PAGE_SLUGS,
} from "@/shared/content";
import { formatPKR, getCurrencyFormat, setCurrencyFormat } from "@/shared/money";

// Phase 9 contract (shared/content.ts): input schemas, page HTML sanitizing (NFR-7) and the
// store currency format applied by formatPKR (FR-A6.2).

describe("formatPKR with the store currency format (FR-A6.2)", () => {
  afterEach(() => setCurrencyFormat("Rs."));

  it("defaults to Rs.", () => {
    expect(getCurrencyFormat()).toBe("Rs.");
    expect(formatPKR(149_900)).toBe("Rs. 1,499");
    expect(formatPKR(149_950)).toBe("Rs. 1,499.50");
    expect(formatPKR(-5_000)).toBe("-Rs. 50");
  });

  it.each([
    ["Rs.", "Rs. 1,499", "Rs. 1,234,567.05", "-Rs. 50"],
    ["Rs", "Rs 1,499", "Rs 1,234,567.05", "-Rs 50"],
    ["PKR", "PKR 1,499", "PKR 1,234,567.05", "-PKR 50"],
    ["₨", "₨ 1,499", "₨ 1,234,567.05", "-₨ 50"],
  ] as const)("formats with %s", (format, plain, big, negative) => {
    setCurrencyFormat(format);
    expect(getCurrencyFormat()).toBe(format);
    expect(formatPKR(149_900)).toBe(plain);
    expect(formatPKR(123_456_705)).toBe(big);
    expect(formatPKR(-5_000)).toBe(negative);
    expect(formatPKR(0)).toBe(`${format} 0`);
  });

  it("offers exactly the four formats the brief lists", () => {
    expect([...CURRENCY_FORMATS]).toEqual(["Rs.", "Rs", "PKR", "₨"]);
  });
});

describe("page HTML sanitizing (NFR-7)", () => {
  it("strips script, event handlers, javascript: and data: links, iframes and styles", () => {
    const dirty =
      '<h2>Returns</h2><script>alert(1)</script><p onclick="x()">Open <b>parcel</b></p>' +
      '<img src=x onerror="alert(1)"><a href="javascript:alert(1)">bad</a><a href="data:text/html,hi">data</a>' +
      '<iframe src="https://evil.test"></iframe><p style="color:red">styled</p><svg onload="alert(1)"></svg>';
    const clean = sanitizeRichText(dirty);
    expect(clean).not.toMatch(/script|onerror|onclick|onload|javascript:|data:|iframe|style=|<img|<svg/i);
    expect(clean).toContain("<h2>Returns</h2>");
    expect(clean).toContain("<b>parcel</b>");
    expect(clean).toContain("styled");
  });

  it("keeps safe links (https, mailto, tel) with rel=noopener", () => {
    const clean = sanitizeRichText('<p><a href="https://wa.me/923001234567">WhatsApp</a> <a href="tel:+923001234567">Call</a> <a href="mailto:hi@zainwear.pk">Mail</a></p>');
    expect(clean).toContain('href="https://wa.me/923001234567"');
    expect(clean).toContain('href="tel:+923001234567"');
    expect(clean).toContain('href="mailto:hi@zainwear.pk"');
    expect(clean).toMatch(/rel="noopener noreferrer"/);
  });
});

describe("content input schemas", () => {
  it("lists the five system pages", () => {
    expect(SYSTEM_PAGE_SLUGS).toEqual(["about-us", "shipping-policy", "return-exchange-policy", "privacy-policy", "terms-and-conditions"]);
  });

  it("pageInputSchema trims, defaults to published and rejects short titles", () => {
    expect(pageInputSchema.parse({ title: "  Size guide ", bodyHtml: "<p>x</p>" })).toMatchObject({ title: "Size guide", isPublished: true });
    expect(pageInputSchema.safeParse({ title: "x", bodyHtml: "" }).success).toBe(false);
    expect(pageInputSchema.safeParse({ title: "Size", bodyHtml: "", metaTitle: "x".repeat(71) }).success).toBe(false);
    expect(pageInputSchema.safeParse({ title: "Size", bodyHtml: "", metaDescription: "x".repeat(171) }).success).toBe(false);
  });

  it("faqInputSchema needs a real question and answer", () => {
    expect(faqInputSchema.parse({ question: "Do you offer COD?", answer: "Yes." })).toMatchObject({ isActive: true });
    expect(faqInputSchema.safeParse({ question: "COD?", answer: "Yes." }).success).toBe(false);
    expect(faqInputSchema.safeParse({ question: "Do you offer COD?", answer: " " }).success).toBe(false);
  });

  it("contactInputSchema normalises the phone and allows an empty email", () => {
    const ok = contactInputSchema.parse({ name: "Ayesha", phone: "0300 1234567", email: "", message: "Where is my parcel please?" });
    expect(ok.phone).toBe("+923001234567");
    const bad = contactInputSchema.safeParse({ name: "A", phone: "12345", email: "nope", message: "short" });
    expect(bad.success).toBe(false);
    const fields = Object.keys(bad.error!.flatten().fieldErrors).sort();
    expect(fields).toEqual(["email", "message", "name", "phone"]);
  });

  it("storeSettingsPatchSchema accepts any subset and validates each field", () => {
    expect(storeSettingsPatchSchema.parse({})).toEqual({});
    expect(storeSettingsPatchSchema.parse({ whatsapp: "03001234567", currencyFormat: "PKR" })).toEqual({ whatsapp: "+923001234567", currencyFormat: "PKR" });
    expect(storeSettingsPatchSchema.parse({ email: null, facebook: null })).toEqual({ email: null, facebook: null });
    for (const bad of [{ name: "" }, { currencyFormat: "USD" }, { email: "x" }, { facebook: "facebook.com/zain" }, { whatsapp: "123" }]) {
      expect(storeSettingsPatchSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("deliverySettingsPatchSchema wants positive integer paisa and open-parcel text", () => {
    expect(deliverySettingsPatchSchema.parse({ codMaxOrderValue: null, freeAboveAmount: 500_000 })).toEqual({ codMaxOrderValue: null, freeAboveAmount: 500_000 });
    for (const bad of [{ codMaxOrderValue: 0 }, { freeAboveAmount: 12.5 }, { openParcelText: " " }, { codEnabled: "yes" }]) {
      expect(deliverySettingsPatchSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("cityPatchSchema needs at least one field", () => {
    expect(cityPatchSchema.safeParse({}).success).toBe(false);
    expect(cityPatchSchema.parse({ codEnabled: false })).toEqual({ codEnabled: false });
  });
});
