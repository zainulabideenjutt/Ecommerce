import { z } from "zod";
import type { StorefrontProductCard } from "./storefront";

export const WISHLIST_MAX_ITEMS = 100;

export const guestWishlistItemSchema = z.object({
  productId: z.number().int().positive(),
  variantId: z
    .number()
    .int()
    .positive()
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  addedAt: z.number().int().nonnegative(),
});
export type GuestWishlistItem = z.output<typeof guestWishlistItemSchema>;

export const wishlistAddSchema = z.object({
  productId: z.number().int().positive(),
  variantId: z.number().int().positive().nullable().optional(),
});
export type WishlistAddInput = z.input<typeof wishlistAddSchema>;

export const wishlistMergeSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        variantId: z.number().int().positive().nullable().optional(),
        addedAt: z.number().int().nonnegative().optional(),
      }),
    )
    .max(WISHLIST_MAX_ITEMS),
});
export type WishlistMergeInput = z.input<typeof wishlistMergeSchema>;

export interface WishlistItemDTO {
  productId: number;
  variantId: number | null;
  addedAt: number;
  product?: StorefrontProductCard;
}

export interface WishlistResponse {
  items: WishlistItemDTO[];
}
