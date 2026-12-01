import { describe, expect, it } from "vitest";
import { t } from "@/i18n";
import { slugify } from "@/shared/slug";

describe("t()", () => {
  it("returns messages and fills placeholders", () => {
    expect(t("store.name")).toBe("Store");
    expect(t("errors.rateLimited", { seconds: 30 })).toBe(
      "Too many attempts. Please wait 30 seconds and try again.",
    );
  });

  it("leaves unknown placeholders untouched", () => {
    expect(t("errors.rateLimited", {})).toContain("{seconds}");
  });
});

describe("slugify", () => {
  it.each([
    ["Men's Shirts & Kurtas", "mens-shirts-kurtas"],
    ["  Lawn 3-Piece  Suit ", "lawn-3-piece-suit"],
    ["Café Crème", "cafe-creme"],
    ["---", ""],
  ])("%j → %j", (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it("caps length without a trailing dash", () => {
    const slug = slugify("a".repeat(79) + " bcd");
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug.endsWith("-")).toBe(false);
  });
});
