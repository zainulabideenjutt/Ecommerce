import { z } from "zod";

// Delivery zones (Phase 13: FR-S.1, FR-A6.3). Fees are integer paisa. A city in no zone uses the default zone.

/** GET /api/admin/delivery-zones → { zones: DeliveryZone[] }. Admin only. */
export interface DeliveryZone {
  id: number;
  name: string;
  fee: number;
  /** Also covers every city that isn't in another zone. */
  isDefault: boolean;
  cityCount: number;
}

/** GET /api/admin/delivery-zones/:id. `cityIds` are the cities placed in this zone by hand. */
export interface DeliveryZoneDetail extends DeliveryZone {
  cityIds: number[];
}

export const MAX_DELIVERY_FEE = 1_000_000; // Rs. 10,000

/** POST /api/admin/delivery-zones; PATCH /:id takes the same fields, all optional. */
export const deliveryZoneSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter a name for this zone.")
    .max(60)
    .transform((v) => v.replace(/\s+/g, " ")),
  fee: z
    .number({ message: "Enter the delivery fee in rupees." })
    .int()
    .min(0, "Enter the delivery fee in rupees.")
    .max(MAX_DELIVERY_FEE, "Enter a fee up to Rs. 10,000."),
  isDefault: z.boolean().optional(),
  cityIds: z.array(z.number().int().positive()).max(1000).optional(),
});
export const deliveryZoneUpdateSchema = deliveryZoneSchema.partial();
export type DeliveryZoneInput = z.input<typeof deliveryZoneSchema>;
export type DeliveryZoneUpdateInput = z.input<typeof deliveryZoneUpdateSchema>;
