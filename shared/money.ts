/**
 * Money is stored and computed as integer paisa (1 rupee = 100 paisa).
 * Formatting happens only at display time.
 */

import type { CurrencyFormat } from "./content";

const grouping = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

// FR-A6.2: the store's currency prefix. The server applies the saved setting; the client
// applies PublicStoreConfig.store.currencyFormat before any price renders.
let currencyPrefix: CurrencyFormat = "Rs.";

export function setCurrencyFormat(format: CurrencyFormat): void {
  currencyPrefix = format;
}

export function getCurrencyFormat(): CurrencyFormat {
  return currencyPrefix;
}

/** Converts a rupee amount (e.g. 1499.5) to integer paisa (149950). */
export function rupeesToPaisa(rupees: number): number {
  if (!Number.isFinite(rupees)) throw new RangeError("Amount must be a finite number");
  return Math.round(rupees * 100);
}

/** Converts integer paisa to rupees (may have a fractional part). */
export function paisaToRupees(paisa: number): number {
  assertPaisa(paisa);
  return paisa / 100;
}

/**
 * Formats paisa as PKR for display: 149900 → "Rs. 1,499", 149950 → "Rs. 1,499.50",
 * -5000 → "-Rs. 50". The prefix follows setCurrencyFormat ("Rs.", "Rs", "PKR", "₨").
 */
export function formatPKR(paisa: number): string {
  assertPaisa(paisa);
  const sign = paisa < 0 ? "-" : "";
  const abs = Math.abs(paisa);
  const rupees = Math.floor(abs / 100);
  const rest = abs % 100;
  const fraction = rest === 0 ? "" : `.${String(rest).padStart(2, "0")}`;
  return `${sign}${currencyPrefix} ${grouping.format(rupees)}${fraction}`;
}

function assertPaisa(paisa: number): void {
  if (!Number.isSafeInteger(paisa)) throw new RangeError("Paisa must be a safe integer");
}
