import { describe, expect, it } from "vitest";
import { formatPKR, paisaToRupees, rupeesToPaisa } from "@/shared/money";

describe("money", () => {
  it("converts rupees to integer paisa without float drift", () => {
    expect(rupeesToPaisa(1499)).toBe(149900);
    expect(rupeesToPaisa(0.1 + 0.2)).toBe(30);
    expect(rupeesToPaisa(1499.995)).toBe(150000);
  });

  it("rejects non-finite amounts", () => {
    expect(() => rupeesToPaisa(Number.NaN)).toThrow(RangeError);
    expect(() => rupeesToPaisa(Infinity)).toThrow(RangeError);
  });

  it("converts paisa back to rupees", () => {
    expect(paisaToRupees(149950)).toBe(1499.5);
    expect(() => paisaToRupees(1.5)).toThrow(RangeError);
  });

  it("formats PKR with grouping and no decimals for whole rupees", () => {
    expect(formatPKR(0)).toBe("Rs. 0");
    expect(formatPKR(149900)).toBe("Rs. 1,499");
    expect(formatPKR(300000)).toBe("Rs. 3,000");
    expect(formatPKR(12500000)).toBe("Rs. 125,000");
  });

  it("shows paisa only when non-zero", () => {
    expect(formatPKR(149950)).toBe("Rs. 1,499.50");
    expect(formatPKR(105)).toBe("Rs. 1.05");
  });

  it("formats negative amounts (discounts)", () => {
    expect(formatPKR(-5000)).toBe("-Rs. 50");
  });

  it("refuses non-integer paisa", () => {
    expect(() => formatPKR(10.5)).toThrow(RangeError);
  });
});
