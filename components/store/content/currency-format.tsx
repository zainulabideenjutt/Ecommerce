"use client";

import { setCurrencyFormat } from "@/shared/money";
import type { CurrencyFormat } from "@/shared/content";

// FR-A6.2: applies the store's currency format to formatPKR. Called during render (not in an
// effect) and placed before the page content, so server and hydration output match.
export function CurrencyFormatSync({ format }: { format: CurrencyFormat }) {
  setCurrencyFormat(format);
  return null;
}
