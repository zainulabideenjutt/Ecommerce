import { z } from "zod";

// Update semantics for write-only secrets:
// - undefined or "" -> keep existing stored secret untouched
// - non-empty string -> encrypt via AES-256-GCM and store
// - null -> clear stored secret
const secretInput = z
  .union([z.string().trim().max(512), z.null()])
  .optional()
  .transform((v) => (v === "" ? undefined : v));

export const paymentSettingsUpdateSchema = z.object({
  cod: z
    .object({
      enabled: z.boolean(),
      maxOrderValue: z.number().int().positive().nullable(),
    })
    .optional(),
  jazzcash: z
    .object({
      enabled: z.boolean(),
      sandbox: z.boolean().default(true),
      merchantId: secretInput,
      password: secretInput,
      integritySalt: secretInput,
    })
    .optional(),
  easypaisa: z
    .object({
      enabled: z.boolean(),
      sandbox: z.boolean().default(true),
      storeId: secretInput,
      hashKey: secretInput,
    })
    .optional(),
});
export type PaymentSettingsUpdateInput = z.input<typeof paymentSettingsUpdateSchema>;

export interface AdminPaymentSettingsDTO {
  cod: {
    enabled: boolean;
    maxOrderValue: number | null;
  };
  jazzcash: {
    enabled: boolean;
    sandbox: boolean;
    merchantIdSet: boolean;
    passwordSet: boolean;
    integritySaltSet: boolean;
    merchantIdMasked: string | null;
  };
  easypaisa: {
    enabled: boolean;
    sandbox: boolean;
    storeIdSet: boolean;
    hashKeySet: boolean;
    storeIdMasked: string | null;
  };
}
