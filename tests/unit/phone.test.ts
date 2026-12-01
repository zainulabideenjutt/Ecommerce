import { describe, expect, it } from "vitest";
import { formatPkMobile, normalizePkMobile, pkMobileSchema } from "@/shared/phone";

describe("Pakistani mobile numbers", () => {
  it.each([
    "+92 300 1234567",
    "+923001234567",
    "0092 300 1234567",
    "923001234567",
    "0300-1234567",
    "03001234567",
    "(0300) 123 4567",
    "300 1234567",
    "  0300.1234567  ",
  ])("normalizes %j", (input) => {
    expect(normalizePkMobile(input)).toBe("+923001234567");
  });

  it.each([
    "",
    "0300123456", // too short
    "030012345678", // too long
    "+92 21 1234567", // landline (Karachi)
    "0213 1234567",
    "+91 300 1234567", // wrong country
    "+92 400 1234567", // not a mobile prefix
    "0300-123456a",
    "92300123456", // 11 digits after 92 is wrong length
  ])("rejects %j", (input) => {
    expect(normalizePkMobile(input)).toBeNull();
  });

  it("formats for display as +92 3XX XXXXXXX", () => {
    expect(formatPkMobile("+923001234567")).toBe("+92 300 1234567");
    expect(formatPkMobile("not-a-number")).toBe("not-a-number");
  });

  it("zod schema outputs the normalized form", () => {
    expect(pkMobileSchema.parse("0321-7654321")).toBe("+923217654321");
    const bad = pkMobileSchema.safeParse("12345");
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.message).toMatch(/valid Pakistani mobile/);
  });
});
