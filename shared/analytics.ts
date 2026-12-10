import { z } from "zod";

// NFR-11: Google Analytics 4 and Meta Pixel. IDs are checked strictly because they are
// placed into script URLs on every storefront page.

/** GA4 web stream measurement ID, e.g. G-AB12CD34EF. */
export const GA4_ID_PATTERN = /^G-[A-Z0-9]{4,20}$/;
/** Meta (Facebook) Pixel ID: digits only. */
export const META_PIXEL_ID_PATTERN = /^\d{6,20}$/;

export const ga4IdSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(GA4_ID_PATTERN, "Enter the measurement ID, it starts with G- (e.g. G-AB12CD34EF).");
export const metaPixelIdSchema = z.string().trim().regex(META_PIXEL_ID_PATTERN, "Enter the Pixel ID, numbers only.");

/** One product line in an analytics event. Prices in paisa, as everywhere else. */
export interface AnalyticsItem {
  /** Product ID (the same ID in every event, so reports join up). */
  id: number | string;
  name: string;
  price: number;
  quantity?: number;
  category?: string;
  variant?: string;
}
