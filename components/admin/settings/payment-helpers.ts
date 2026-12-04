import { ApiError, parseRupees, rupeesText } from "@/client/admin-api";
import {
  paymentSettingsUpdateSchema,
  type AdminPaymentSettingsDTO,
  type PaymentSettingsUpdateInput,
} from "@/shared/payments";

export interface SecretFieldInput {
  value: string;
  clear: boolean;
}

export interface PaymentFormValues {
  codEnabled: boolean;
  codMaxText: string;
  jazzcashEnabled: boolean;
  jazzcashSandbox: boolean;
  jazzcashMerchantId: SecretFieldInput;
  jazzcashPassword: SecretFieldInput;
  jazzcashIntegritySalt: SecretFieldInput;
  easypaisaEnabled: boolean;
  easypaisaSandbox: boolean;
  easypaisaStoreId: SecretFieldInput;
  easypaisaHashKey: SecretFieldInput;
  easypaisaAccountNum: SecretFieldInput;
  easypaisaUsername: SecretFieldInput;
  easypaisaPassword: SecretFieldInput;
}

export const PAYMENT_COPY = {
  codSubtitle: "Primary payment method across Pakistan with open-parcel verification.",
  codMaxHint: "Orders above this limit require JazzCash or Easypaisa prepayment. Leave blank for no limit.",
  openParcelLabel: "Open-parcel policy",
  openParcelHint: "Displayed on checkout. Edit it in Delivery & Cities.",
  encryptedNote: "Stored AES-256-GCM encrypted; never returned to the client",
  sandbox: "Sandbox mode",
  unsaved: "Unsaved changes",
  jazzcashSubtitle: "Mobile wallet & MPIN checkout for instant order confirmation.",
  easypaisaSubtitle: "Direct Easypaisa account & OTC token payments.",
  sandboxHint: "Use sandbox credentials while testing checkout.",
  clearSecret: "Clear",
  undoClear: "Undo",
  willClearHint: "Will be cleared when you save.",
  currentMaskedHint: "Current: {masked}",
  invalidMaxAmount: "Enter a valid positive PKR amount or leave blank.",
  notConfigured: "Not configured",
  enterValuePlaceholder: "Enter credential",
  validationSummary: "Please check the highlighted fields.",
} as const;

export const emptySecretInput = (): SecretFieldInput => ({ value: "", clear: false });

export function resolveSecretPayload(input: SecretFieldInput): string | null {
  if (input.clear) return null;
  return input.value.trim();
}

export function initialPaymentFormValues(dto: AdminPaymentSettingsDTO): PaymentFormValues {
  return {
    codEnabled: dto.cod.enabled,
    codMaxText: rupeesText(dto.cod.maxOrderValue),
    jazzcashEnabled: dto.jazzcash.enabled,
    jazzcashSandbox: dto.jazzcash.sandbox,
    jazzcashMerchantId: emptySecretInput(),
    jazzcashPassword: emptySecretInput(),
    jazzcashIntegritySalt: emptySecretInput(),
    easypaisaEnabled: dto.easypaisa.enabled,
    easypaisaSandbox: dto.easypaisa.sandbox,
    easypaisaStoreId: emptySecretInput(),
    easypaisaHashKey: emptySecretInput(),
    easypaisaAccountNum: emptySecretInput(),
    easypaisaUsername: emptySecretInput(),
    easypaisaPassword: emptySecretInput(),
  };
}

export function buildPaymentSettingsPayload(values: PaymentFormValues): PaymentSettingsUpdateInput {
  const maxOrderValue = parseRupees(values.codMaxText);
  return {
    cod: {
      enabled: values.codEnabled,
      maxOrderValue: maxOrderValue === null || Number.isNaN(maxOrderValue) ? null : maxOrderValue,
    },
    jazzcash: {
      enabled: values.jazzcashEnabled,
      sandbox: values.jazzcashSandbox,
      merchantId: resolveSecretPayload(values.jazzcashMerchantId),
      password: resolveSecretPayload(values.jazzcashPassword),
      integritySalt: resolveSecretPayload(values.jazzcashIntegritySalt),
    },
    easypaisa: {
      enabled: values.easypaisaEnabled,
      sandbox: values.easypaisaSandbox,
      storeId: resolveSecretPayload(values.easypaisaStoreId),
      hashKey: resolveSecretPayload(values.easypaisaHashKey),
      accountNum: resolveSecretPayload(values.easypaisaAccountNum),
      username: resolveSecretPayload(values.easypaisaUsername),
      password: resolveSecretPayload(values.easypaisaPassword),
    },
  };
}

export const PAYMENT_API_TO_UI_FIELD: Record<string, keyof PaymentFormValues> = {
  "cod.enabled": "codEnabled",
  "cod.maxOrderValue": "codMaxText",
  cod: "codMaxText",
  codMaxText: "codMaxText",
  "jazzcash.enabled": "jazzcashEnabled",
  "jazzcash.sandbox": "jazzcashSandbox",
  "jazzcash.merchantId": "jazzcashMerchantId",
  jazzcashMerchantId: "jazzcashMerchantId",
  "jazzcash.password": "jazzcashPassword",
  jazzcashPassword: "jazzcashPassword",
  "jazzcash.integritySalt": "jazzcashIntegritySalt",
  jazzcashIntegritySalt: "jazzcashIntegritySalt",
  "easypaisa.enabled": "easypaisaEnabled",
  "easypaisa.sandbox": "easypaisaSandbox",
  "easypaisa.storeId": "easypaisaStoreId",
  easypaisaStoreId: "easypaisaStoreId",
  "easypaisa.hashKey": "easypaisaHashKey",
  easypaisaHashKey: "easypaisaHashKey",
  "easypaisa.accountNum": "easypaisaAccountNum",
  easypaisaAccountNum: "easypaisaAccountNum",
  "easypaisa.username": "easypaisaUsername",
  easypaisaUsername: "easypaisaUsername",
  "easypaisa.password": "easypaisaPassword",
  easypaisaPassword: "easypaisaPassword",
};

const PAYMENT_INLINE_FIELDS = new Set<keyof PaymentFormValues>([
  "codMaxText",
  "jazzcashMerchantId",
  "jazzcashPassword",
  "jazzcashIntegritySalt",
  "easypaisaStoreId",
  "easypaisaHashKey",
  "easypaisaAccountNum",
  "easypaisaUsername",
  "easypaisaPassword",
]);

export function validatePaymentForm({ value }: { value: PaymentFormValues }) {
  const fields: Partial<Record<keyof PaymentFormValues, string>> = {};
  const max = parseRupees(value.codMaxText);
  if (Number.isNaN(max) || max === 0) {
    fields.codMaxText = PAYMENT_COPY.invalidMaxAmount;
  }

  const rootErrors: string[] = [];
  const parsed = paymentSettingsUpdateSchema.safeParse(buildPaymentSettingsPayload(value));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = issue.path.map(String).join(".");
      const mapped = PAYMENT_API_TO_UI_FIELD[key];
      if (mapped) {
        fields[mapped] ??= issue.message;
      } else {
        rootErrors.push(issue.message);
      }
    }
  }

  if (Object.keys(fields).length > 0 || rootErrors.length > 0) {
    return {
      form: rootErrors[0] ?? PAYMENT_COPY.validationSummary,
      fields,
    };
  }
  return undefined;
}

export function mapPaymentApiError(error: unknown): unknown {
  if (!(error instanceof ApiError)) return error;
  const mappedFields: Record<string, string[]> = {};
  const extraMessages: string[] = [];

  for (const [key, msgs] of Object.entries(error.fields)) {
    if (!msgs || msgs.length === 0) continue;
    const uiKey = PAYMENT_API_TO_UI_FIELD[key];
    if (uiKey && PAYMENT_INLINE_FIELDS.has(uiKey)) {
      (mappedFields[uiKey] ??= []).push(...msgs);
    } else {
      extraMessages.push(...msgs);
    }
  }

  if (Object.keys(mappedFields).length > 0) {
    return new ApiError(error.status, error.code, error.message, mappedFields);
  }
  if (extraMessages.length > 0) {
    return new ApiError(error.status, error.code, extraMessages[0] ?? error.message, {});
  }
  return error;
}
