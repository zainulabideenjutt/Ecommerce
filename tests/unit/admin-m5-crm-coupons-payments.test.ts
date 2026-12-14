import { FieldApi, FormApi } from "@tanstack/react-form";
import { describe, expect, it } from "vitest";
import { ApiError, parseRupees, rupeesText } from "@/client/admin-api";
import {
  basisPointsToPercentInput,
  buildCouponsListHref,
  COUPON_COPY,
  formatCouponDiscount,
  initialCouponFormValues,
  mapCouponApiError,
  parseOptionalPositiveInt,
  percentInputToBasisPoints,
  pktDateEnd,
  pktDateStart,
  toCouponPayload,
  toPktDateInput,
  validateCouponForm,
  type CouponFormValues,
} from "@/components/admin/coupons/coupon-helpers";
import { computeCouponDiscount } from "@/server/services/coupons";
import {
  buildCustomersListHref,
  canToggleCodBlock,
  getCustomerInitials,
  getCustomerStatus,
} from "@/components/admin/customers/customer-helpers";
import {
  buildPaymentSettingsPayload,
  emptySecretInput,
  initialPaymentFormValues,
  mapPaymentApiError,
  PAYMENT_COPY,
  resolveSecretPayload,
  validatePaymentForm,
  type PaymentFormValues,
} from "@/components/admin/settings/payment-helpers";
import { formatPKR } from "@/shared/money";
import { paymentSettingsUpdateSchema, type AdminPaymentSettingsDTO } from "@/shared/payments";

describe("M5 Coupons unit helpers", () => {
  it("converts percentage inputs to basis points and back accurately", () => {
    expect(percentInputToBasisPoints("15")).toBe(1500);
    expect(percentInputToBasisPoints("15%")).toBe(1500);
    expect(percentInputToBasisPoints("12.5")).toBe(1250);
    expect(percentInputToBasisPoints("0.01")).toBe(1);
    expect(percentInputToBasisPoints("100")).toBe(10_000);
    expect(percentInputToBasisPoints("  ")).toBeNull();

    expect(Number.isNaN(percentInputToBasisPoints("0"))).toBe(true);
    expect(Number.isNaN(percentInputToBasisPoints("100.01"))).toBe(true);
    expect(Number.isNaN(percentInputToBasisPoints("12.345"))).toBe(true);
    expect(Number.isNaN(percentInputToBasisPoints("abc"))).toBe(true);

    expect(basisPointsToPercentInput(1500)).toBe("15");
    expect(basisPointsToPercentInput(1250)).toBe("12.5");
    expect(basisPointsToPercentInput(1)).toBe("0.01");
    expect(basisPointsToPercentInput(10_000)).toBe("100");
    expect(basisPointsToPercentInput(null)).toBe("");
    expect(basisPointsToPercentInput(0)).toBe("");
  });

  it("formats coupon discounts and converts Rs. <-> paisa cleanly", () => {
    expect(parseRupees("500")).toBe(50_000);
    expect(parseRupees("1,499.50")).toBe(149_950);
    expect(parseRupees("")).toBeNull();
    expect(Number.isNaN(parseRupees("-10"))).toBe(true);

    expect(rupeesText(50_000)).toBe("500");
    expect(rupeesText(149_950)).toBe("1499.50");
    expect(rupeesText(null)).toBe("");

    expect(formatCouponDiscount({ type: "percent", value: 1500 })).toBe("15% off");
    expect(formatCouponDiscount({ type: "percent", value: 1250 })).toBe("12.5% off");
    expect(formatCouponDiscount({ type: "fixed", value: 50_000 })).toBe(`${formatPKR(50_000)} off`);
  });

  it("parses PKT validity dates, optional limits, and list hrefs", () => {
    const startMs = pktDateStart("2026-01-15");
    const endMs = pktDateEnd("2026-01-31");
    expect(startMs).toBe(Date.parse("2026-01-15T00:00:00+05:00"));
    expect(endMs).toBe(Date.parse("2026-01-31T23:59:59+05:00"));
    expect(toPktDateInput(startMs)).toBe("2026-01-15");
    expect(toPktDateInput(endMs)).toBe("2026-01-31");
    expect(toPktDateInput(null)).toBe("");
    expect(pktDateStart("")).toBeNull();

    expect(parseOptionalPositiveInt("")).toBeNull();
    expect(parseOptionalPositiveInt("200")).toBe(200);
    expect(Number.isNaN(parseOptionalPositiveInt("0"))).toBe(true);
    expect(Number.isNaN(parseOptionalPositiveInt("1.5"))).toBe(true);

    expect(buildCouponsListHref({})).toBe("/admin/coupons");
    expect(buildCouponsListHref({ q: "WINTER", status: "active", page: 2 })).toBe(
      "/admin/coupons?q=WINTER&status=active&page=2",
    );
  });

  it("computes per-item vs overall-order coupon discounts accurately", () => {
    const fiveDistinctLines = [
      { unitPrice: 100_000, quantity: 1, lineTotal: 100_000 },
      { unitPrice: 120_000, quantity: 1, lineTotal: 120_000 },
      { unitPrice: 80_000, quantity: 1, lineTotal: 80_000 },
      { unitPrice: 50_000, quantity: 1, lineTotal: 50_000 },
      { unitPrice: 40_000, quantity: 1, lineTotal: 40_000 },
    ];
    expect(
      computeCouponDiscount(
        { type: "fixed", value: 20_000, maxDiscountPaisa: null, applyPerItem: true },
        fiveDistinctLines,
      ),
    ).toBe(100_000);

    expect(
      computeCouponDiscount(
        { type: "fixed", value: 20_000, maxDiscountPaisa: null, applyPerItem: true },
        [{ unitPrice: 100_000, quantity: 5, lineTotal: 500_000 }],
      ),
    ).toBe(100_000);

    expect(
      computeCouponDiscount(
        { type: "fixed", value: 20_000, maxDiscountPaisa: null, applyPerItem: true },
        [
          { unitPrice: 15_000, quantity: 2, lineTotal: 30_000 },
          { unitPrice: 100_000, quantity: 1, lineTotal: 100_000 },
        ],
      ),
    ).toBe(50_000);

    expect(
      computeCouponDiscount(
        { type: "fixed", value: 20_000, maxDiscountPaisa: null, applyPerItem: false },
        fiveDistinctLines,
      ),
    ).toBe(20_000);

    const fivePercentLines = [{ unitPrice: 150_000, quantity: 5, lineTotal: 750_000 }];
    expect(
      computeCouponDiscount(
        { type: "percent", value: 2000, maxDiscountPaisa: 20_000, applyPerItem: true },
        fivePercentLines,
      ),
    ).toBe(100_000);
    expect(
      computeCouponDiscount(
        { type: "percent", value: 2000, maxDiscountPaisa: 20_000, applyPerItem: false },
        fivePercentLines,
      ),
    ).toBe(20_000);
  });

  it("defaults applyPerItem to true for new coupons and preserves explicit false on edit", () => {
    const fresh = initialCouponFormValues();
    expect(fresh.applyPerItem).toBe(true);
    expect(toCouponPayload({ ...fresh, code: "SAVE200", type: "fixed", valueText: "200" }).applyPerItem).toBe(true);

    const edited = initialCouponFormValues({
      id: 1,
      code: "SAVE200",
      type: "fixed",
      value: 20_000,
      minOrderPaisa: 0,
      maxDiscountPaisa: null,
      usageLimit: null,
      perCustomerLimit: null,
      usedCount: 0,
      appliesTo: "all",
      applyPerItem: false,
      startsAt: null,
      endsAt: null,
      isActive: true,
      status: "active",
      createdAt: 0,
      updatedAt: 0,
      productIds: [],
      categoryIds: [],
    });
    expect(edited.applyPerItem).toBe(false);
    expect(toCouponPayload(edited).applyPerItem).toBe(false);
  });
});

describe("M5 Payment settings payload helpers", () => {
  const sampleDto: AdminPaymentSettingsDTO = {
    cod: { enabled: true, maxOrderValue: 1_500_000 },
    jazzcash: {
      enabled: true,
      sandbox: true,
      merchantIdSet: true,
      passwordSet: true,
      integritySaltSet: false,
      merchantIdMasked: "****1234",
    },
    easypaisa: {
      enabled: false,
      sandbox: false,
      storeIdSet: true,
      hashKeySet: true,
      storeIdMasked: "****5678",
      accountNumSet: false,
      accountNumMasked: null,
      usernameSet: false,
      passwordSet: false,
    },
  };

  it("preserves existing secrets when blank, updates on non-empty input, and sends null on clear", () => {
    expect(resolveSecretPayload({ value: "", clear: false })).toBe("");
    expect(resolveSecretPayload({ value: "  new-secret  ", clear: false })).toBe("new-secret");
    expect(resolveSecretPayload({ value: "ignored", clear: true })).toBeNull();

    const values = initialPaymentFormValues(sampleDto);
    expect(values.codMaxText).toBe("15000");

    values.jazzcashPassword = { value: "updated-pass", clear: false };
    values.jazzcashIntegritySalt = { value: "", clear: true };
    values.easypaisaStoreId = emptySecretInput();
    values.easypaisaHashKey = { value: "", clear: true };

    const rawPayload = buildPaymentSettingsPayload(values);
    expect(rawPayload.cod).toEqual({ enabled: true, maxOrderValue: 1_500_000 });
    expect(rawPayload.jazzcash).toEqual({
      enabled: true,
      sandbox: true,
      merchantId: "",
      password: "updated-pass",
      integritySalt: null,
    });
    expect(rawPayload.easypaisa).toEqual({
      enabled: false,
      sandbox: false,
      storeId: "",
      hashKey: null,
      accountNum: "",
      username: "",
      password: "",
    });

    // Validate against the server Zod schema: "" transforms to undefined (preserve), non-empty stays string, null stays null.
    const parsed = paymentSettingsUpdateSchema.parse(rawPayload);
    expect(parsed.jazzcash?.merchantId).toBeUndefined();
    expect(parsed.jazzcash?.password).toBe("updated-pass");
    expect(parsed.jazzcash?.integritySalt).toBeNull();
    expect(parsed.easypaisa?.storeId).toBeUndefined();
    expect(parsed.easypaisa?.hashKey).toBeNull();
  });

  it("allows clearing maxOrderValue to null when left blank", () => {
    const values = initialPaymentFormValues(sampleDto);
    values.codMaxText = "";
    const parsed = paymentSettingsUpdateSchema.parse(buildPaymentSettingsPayload(values));
    expect(parsed.cod?.maxOrderValue).toBeNull();
  });
});

describe("M5 Customer CRM helpers", () => {
  it("computes initials, status precedence, COD eligibility, and underscore segment links", () => {
    expect(getCustomerInitials("Bilal Raza")).toBe("BR");
    expect(getCustomerInitials("Ayesha")).toBe("AY");
    expect(getCustomerInitials("  ")).toBe("?");

    expect(getCustomerStatus({ banned: true, codBlocked: true })).toBe("banned");
    expect(getCustomerStatus({ banned: false, codBlocked: true })).toBe("cod_blocked");
    expect(getCustomerStatus({ banned: false, codBlocked: false })).toBe("active");

    expect(canToggleCodBlock({ phoneNumber: "+923001234567" })).toBe(true);
    expect(canToggleCodBlock({ phoneNumber: null })).toBe(false);

    expect(buildCustomersListHref({ segment: "all" })).toBe("/admin/customers");
    expect(buildCustomersListHref({ q: "0300", segment: "cod_blocked", page: 2 })).toBe(
      "/admin/customers?q=0300&segment=cod_blocked&page=2",
    );
  });
});

async function submitCouponWithMountedFields(overrides: Partial<CouponFormValues>) {
  let submitted = false;
  const form = new FormApi({
    defaultValues: {
      ...initialCouponFormValues(),
      code: "WINTER15",
      valueText: "15",
      ...overrides,
    },
    validators: { onSubmit: validateCouponForm },
    onSubmit: () => {
      submitted = true;
    },
  });
  const unmountForm = form.mount();
  const fieldNames = [
    "code",
    "type",
    "valueText",
    "maxDiscountText",
    "minSubtotalText",
    "usageLimitText",
    "perCustomerLimitText",
    "startsAtDate",
    "endsAtDate",
    "appliesTo",
    "productIds",
    "categoryIds",
    "isActive",
  ] as const;
  const mounted: Partial<
    Record<(typeof fieldNames)[number], { field: { state: { meta: { errors: unknown[] } } }; unmount: () => void }>
  > = {};
  for (const name of fieldNames) {
    const field = new FieldApi({ form, name });
    mounted[name] = { field, unmount: field.mount() };
  }

  try {
    await form.handleSubmit();
    const fieldErrors = {} as Record<(typeof fieldNames)[number], unknown[]>;
    for (const name of fieldNames) {
      fieldErrors[name] = mounted[name]?.field.state.meta.errors ?? [];
    }
    return {
      submitted,
      formErrors: form.state.errors,
      fieldErrors,
    };
  } finally {
    for (const entry of Object.values(mounted)) entry?.unmount();
    unmountForm();
  }
}

async function submitPaymentsWithMountedFields(
  dto: AdminPaymentSettingsDTO,
  overrides: Partial<PaymentFormValues>,
) {
  let submitted = false;
  const form = new FormApi({
    defaultValues: {
      ...initialPaymentFormValues(dto),
      ...overrides,
    },
    validators: { onSubmit: validatePaymentForm },
    onSubmit: () => {
      submitted = true;
    },
  });
  const unmountForm = form.mount();
  const fieldNames = [
    "codEnabled",
    "codMaxText",
    "jazzcashEnabled",
    "jazzcashSandbox",
    "jazzcashMerchantId",
    "jazzcashPassword",
    "jazzcashIntegritySalt",
    "easypaisaEnabled",
    "easypaisaSandbox",
    "easypaisaStoreId",
    "easypaisaHashKey",
  ] as const;
  const mounted: Partial<
    Record<(typeof fieldNames)[number], { field: { state: { meta: { errors: unknown[] } } }; unmount: () => void }>
  > = {};
  for (const name of fieldNames) {
    const field = new FieldApi({ form, name });
    mounted[name] = { field, unmount: field.mount() };
  }

  try {
    await form.handleSubmit();
    const fieldErrors = {} as Record<(typeof fieldNames)[number], unknown[]>;
    for (const name of fieldNames) {
      fieldErrors[name] = mounted[name]?.field.state.meta.errors ?? [];
    }
    return {
      submitted,
      formErrors: form.state.errors,
      fieldErrors,
    };
  } finally {
    for (const entry of Object.values(mounted)) entry?.unmount();
    unmountForm();
  }
}

describe("M5 TanStack Form validation key alignment", () => {
  const sampleDto: AdminPaymentSettingsDTO = {
    cod: { enabled: true, maxOrderValue: 1_500_000 },
    jazzcash: {
      enabled: true,
      sandbox: true,
      merchantIdSet: false,
      passwordSet: false,
      integritySaltSet: false,
      merchantIdMasked: null,
    },
    easypaisa: {
      enabled: false,
      sandbox: true,
      storeIdSet: false,
      hashKeySet: false,
      storeIdMasked: null,
      accountNumSet: false,
      accountNumMasked: null,
      usernameSet: false,
      passwordSet: false,
    },
  };

  it("populates mounted CouponForm field errors for invalid percentages, limits, and dates", async () => {
    for (const badPercent of ["0", "100.01", "12.345"]) {
      const res = await submitCouponWithMountedFields({ type: "percent", valueText: badPercent });
      expect(res.submitted).toBe(false);
      expect(res.formErrors).toEqual([COUPON_COPY.validationSummary]);
      expect(res.fieldErrors.valueText).toEqual([COUPON_COPY.invalidPercent]);
    }

    const fixedZero = await submitCouponWithMountedFields({ type: "fixed", valueText: "0" });
    expect(fixedZero.submitted).toBe(false);
    expect(fixedZero.fieldErrors.valueText.length).toBeGreaterThan(0);

    const badDateRange = await submitCouponWithMountedFields({
      startsAtDate: "2026-05-10",
      endsAtDate: "2026-05-01",
    });
    expect(badDateRange.submitted).toBe(false);
    expect(badDateRange.formErrors).toEqual([COUPON_COPY.validationSummary]);
    expect(badDateRange.fieldErrors.endsAtDate).toEqual([COUPON_COPY.invalidDateRange]);

    const multi = await submitCouponWithMountedFields({
      code: "",
      type: "percent",
      valueText: "15",
      maxDiscountText: "0",
      minSubtotalText: "abc",
      usageLimitText: "0",
      perCustomerLimitText: "-1",
      startsAtDate: "2026-05-10",
      endsAtDate: "2026-05-01",
      appliesTo: "products",
      productIds: [],
    });
    expect(multi.submitted).toBe(false);
    expect(multi.formErrors).toEqual([COUPON_COPY.validationSummary]);
    expect(multi.fieldErrors.code.length).toBeGreaterThan(0);
    expect(multi.fieldErrors.maxDiscountText).toEqual([COUPON_COPY.invalidRupees]);
    expect(multi.fieldErrors.minSubtotalText).toEqual([COUPON_COPY.invalidRupees]);
    expect(multi.fieldErrors.usageLimitText).toEqual([COUPON_COPY.invalidPositiveInt]);
    expect(multi.fieldErrors.perCustomerLimitText).toEqual([COUPON_COPY.invalidPositiveInt]);
    expect(multi.fieldErrors.endsAtDate.length).toBeGreaterThan(0);
    expect(multi.fieldErrors.productIds.length).toBeGreaterThan(0);
  });

  it("allows valid CouponForm values to submit with zero field/form errors", async () => {
    const res = await submitCouponWithMountedFields({
      code: "EID20",
      type: "percent",
      valueText: "20",
      maxDiscountText: "1500",
      minSubtotalText: "2000",
      usageLimitText: "100",
      perCustomerLimitText: "1",
      startsAtDate: "2026-05-01",
      endsAtDate: "2026-05-10",
    });
    expect(res.submitted).toBe(true);
    expect(res.formErrors).toEqual([]);
    expect(res.fieldErrors.valueText).toEqual([]);
    expect(res.fieldErrors.endsAtDate).toEqual([]);
  });

  it("maps server Coupon API field keys to mounted UI field keys", () => {
    const apiErr = new ApiError(422, "VALIDATION_ERROR", "Check fields", {
      code: ["Already taken"],
      value: ["Too high"],
      minOrderPaisa: ["Invalid minimum"],
      maxDiscountPaisa: ["Invalid cap"],
      usageLimit: ["Invalid usage limit"],
      perCustomerLimit: ["Invalid per-customer limit"],
      startsAt: ["Invalid start"],
      endsAt: ["Invalid end"],
    });
    const mapped = mapCouponApiError(apiErr) as ApiError;
    expect(mapped.fields).toEqual({
      code: ["Already taken"],
      valueText: ["Too high"],
      minSubtotalText: ["Invalid minimum"],
      maxDiscountText: ["Invalid cap"],
      usageLimitText: ["Invalid usage limit"],
      perCustomerLimitText: ["Invalid per-customer limit"],
      startsAtDate: ["Invalid start"],
      endsAtDate: ["Invalid end"],
    });
  });

  it("populates mounted PaymentSettingsForm field errors on codMaxText and secret fields", async () => {
    for (const badMax of ["0", "abc", "-50"]) {
      const res = await submitPaymentsWithMountedFields(sampleDto, { codMaxText: badMax });
      expect(res.submitted).toBe(false);
      expect(res.formErrors).toEqual([PAYMENT_COPY.validationSummary]);
      expect(res.fieldErrors.codMaxText).toEqual([PAYMENT_COPY.invalidMaxAmount]);
    }

    const longSecret = await submitPaymentsWithMountedFields(sampleDto, {
      codMaxText: "15000",
      jazzcashMerchantId: { value: "x".repeat(513), clear: false },
    });
    expect(longSecret.submitted).toBe(false);
    expect(longSecret.formErrors).toEqual([PAYMENT_COPY.validationSummary]);
    expect(longSecret.fieldErrors.jazzcashMerchantId.length).toBeGreaterThan(0);

    const valid = await submitPaymentsWithMountedFields(sampleDto, { codMaxText: "" });
    expect(valid.submitted).toBe(true);
    expect(valid.formErrors).toEqual([]);
    expect(valid.fieldErrors.codMaxText).toEqual([]);
  });

  it("maps server Payment API field keys to mounted UI field keys", () => {
    const apiErr = new ApiError(422, "VALIDATION_ERROR", "Check fields", {
      "cod.maxOrderValue": ["Must be positive"],
      "jazzcash.merchantId": ["Too long"],
      "easypaisa.hashKey": ["Invalid key"],
    });
    const mapped = mapPaymentApiError(apiErr) as ApiError;
    expect(mapped.fields).toEqual({
      codMaxText: ["Must be positive"],
      jazzcashMerchantId: ["Too long"],
      easypaisaHashKey: ["Invalid key"],
    });
  });
});
