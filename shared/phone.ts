import { z } from "zod";

/**
 * Pakistani mobile numbers. Stored as "+923XXXXXXXXX"; shown as "+92 3XX XXXXXXX".
 * Accepted input: +92 3XX XXXXXXX, 0092…, 92…, 03XX XXXXXXX, 3XX XXXXXXX,
 * with spaces, dashes, dots or brackets.
 */

const MOBILE = /^3\d{9}$/;

/** Returns the normalized "+923XXXXXXXXX" form, or null if the input isn't a PK mobile. */
export function normalizePkMobile(input: string): string | null {
  const compact = input.trim().replace(/[\s\-().]/g, "");
  let digits: string;
  if (compact.startsWith("+92")) digits = compact.slice(3);
  else if (compact.startsWith("0092")) digits = compact.slice(4);
  else if (compact.startsWith("92") && compact.length === 12) digits = compact.slice(2);
  else if (compact.startsWith("0")) digits = compact.slice(1);
  else digits = compact;
  return MOBILE.test(digits) ? `+92${digits}` : null;
}

/** "+923001234567" → "+92 300 1234567". Returns the input unchanged if it isn't normalized. */
export function formatPkMobile(normalized: string): string {
  const m = /^\+92(3\d{2})(\d{7})$/.exec(normalized);
  return m ? `+92 ${m[1]} ${m[2]}` : normalized;
}

/** Zod schema: accepts any supported input format and outputs the normalized form. */
export const pkMobileSchema = z.string().transform((value, ctx) => {
  const normalized = normalizePkMobile(value);
  if (!normalized) {
    ctx.addIssue({
      code: "custom",
      message: "Enter a valid Pakistani mobile number, e.g. +92 300 1234567",
    });
    return z.NEVER;
  }
  return normalized;
});

/** For display: PK mobiles as "+92 3XX XXXXXXX"; anything else (landline, UAN) as entered. */
export function displayPhone(input: string): string {
  const normalized = normalizePkMobile(input);
  return normalized ? formatPkMobile(normalized) : input.trim();
}

/** For tel: links — digits with a leading +. */
export function telHref(input: string): string {
  const normalized = normalizePkMobile(input);
  return `tel:${normalized ?? input.replace(/[^\d+]/g, "")}`;
}
