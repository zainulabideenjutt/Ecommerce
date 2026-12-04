import { eq, inArray } from "drizzle-orm";
import type { AdminPaymentSettingsDTO, PaymentSettingsUpdateInput } from "@/shared/payments";
import type { StaffUser } from "../auth/middleware";
import type { Conn, DB } from "../db/client";
import { settings } from "../db/schema";
import { decryptSecret, encryptSecret } from "../lib/crypto";
import { validationError } from "../lib/errors";
import { t } from "@/i18n";
import { logActivity } from "./activity-log";
import { getSettings, setSettings } from "./settings";

const GATEWAY_EXTRA_KEYS = [
  "payments.jazzcash.sandbox",
  "payments.jazzcash.merchant_id",
  "payments.jazzcash.password",
  "payments.jazzcash.integrity_salt",
  "payments.easypaisa.sandbox",
  "payments.easypaisa.store_id",
  "payments.easypaisa.hash_key",
  "payments.easypaisa.account_num",
  "payments.easypaisa.username",
  "payments.easypaisa.password",
] as const;

type GatewayExtraKey = (typeof GATEWAY_EXTRA_KEYS)[number];

function readRawRows(db: Conn): Map<string, { value: unknown; isSecret: boolean }> {
  const rows = db
    .select({ key: settings.key, value: settings.value, isSecret: settings.isSecret })
    .from(settings)
    .where(inArray(settings.key, [...GATEWAY_EXTRA_KEYS]))
    .all();
  return new Map(rows.map((r) => [r.key, { value: r.value, isSecret: r.isSecret }]));
}

function maskEncryptedValue(raw: unknown): { isSet: boolean; masked: string | null } {
  if (typeof raw !== "string" || raw.length === 0) {
    return { isSet: false, masked: null };
  }
  try {
    const plain = decryptSecret(raw);
    if (!plain) return { isSet: false, masked: null };
    const tail = plain.length > 4 ? plain.slice(-4) : "";
    return { isSet: true, masked: tail ? `****${tail}` : "****" };
  } catch {
    return { isSet: true, masked: "****" };
  }
}

export interface JazzCashCredentials {
  sandbox: boolean;
  merchantId: string;
  password: string;
  integritySalt: string;
}
export interface EasypaisaCredentials {
  sandbox: boolean;
  storeId: string;
  hashKey: string;
  accountNum: string;
  username: string;
  password: string;
}
export interface GatewayCredentials {
  jazzcash: JazzCashCredentials | null;
  easypaisa: EasypaisaCredentials | null;
}

function plain(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0) return "";
  try {
    return decryptSecret(raw);
  } catch {
    return "";
  }
}

/** Decrypted gateway credentials, server-only (NFR-8). A gateway is null until every field it needs is set. */
export function getGatewayCredentials(db: Conn): GatewayCredentials {
  const raw = readRawRows(db);
  const val = (k: GatewayExtraKey) => plain(raw.get(k)?.value);
  const sandbox = (k: GatewayExtraKey) => (typeof raw.get(k)?.value === "boolean" ? (raw.get(k)!.value as boolean) : true);
  const jc: JazzCashCredentials = {
    sandbox: sandbox("payments.jazzcash.sandbox"),
    merchantId: val("payments.jazzcash.merchant_id"),
    password: val("payments.jazzcash.password"),
    integritySalt: val("payments.jazzcash.integrity_salt"),
  };
  const ep: EasypaisaCredentials = {
    sandbox: sandbox("payments.easypaisa.sandbox"),
    storeId: val("payments.easypaisa.store_id"),
    hashKey: val("payments.easypaisa.hash_key"),
    accountNum: val("payments.easypaisa.account_num"),
    username: val("payments.easypaisa.username"),
    password: val("payments.easypaisa.password"),
  };
  const complete = (o: object) => Object.values(o).every((v) => v !== "");
  return { jazzcash: complete(jc) ? jc : null, easypaisa: complete(ep) ? ep : null };
}

export function getAdminPaymentSettings(db: Conn): AdminPaymentSettingsDTO {
  const pub = getSettings(db, [
    "payments.cod.enabled",
    "cod.max_order_value",
    "payments.jazzcash.enabled",
    "payments.easypaisa.enabled",
  ]);
  const raw = readRawRows(db);

  const jcSandbox = raw.get("payments.jazzcash.sandbox")?.value;
  const epSandbox = raw.get("payments.easypaisa.sandbox")?.value;
  const jcMerchant = maskEncryptedValue(raw.get("payments.jazzcash.merchant_id")?.value);
  const jcPass = maskEncryptedValue(raw.get("payments.jazzcash.password")?.value);
  const jcSalt = maskEncryptedValue(raw.get("payments.jazzcash.integrity_salt")?.value);
  const epStore = maskEncryptedValue(raw.get("payments.easypaisa.store_id")?.value);
  const epHash = maskEncryptedValue(raw.get("payments.easypaisa.hash_key")?.value);
  const epAccount = maskEncryptedValue(raw.get("payments.easypaisa.account_num")?.value);
  const epUser = maskEncryptedValue(raw.get("payments.easypaisa.username")?.value);
  const epPass = maskEncryptedValue(raw.get("payments.easypaisa.password")?.value);

  return {
    cod: {
      enabled: pub["payments.cod.enabled"],
      maxOrderValue: pub["cod.max_order_value"],
    },
    jazzcash: {
      enabled: pub["payments.jazzcash.enabled"],
      sandbox: typeof jcSandbox === "boolean" ? jcSandbox : true,
      merchantIdSet: jcMerchant.isSet,
      passwordSet: jcPass.isSet,
      integritySaltSet: jcSalt.isSet,
      merchantIdMasked: jcMerchant.masked,
    },
    easypaisa: {
      enabled: pub["payments.easypaisa.enabled"],
      sandbox: typeof epSandbox === "boolean" ? epSandbox : true,
      storeIdSet: epStore.isSet,
      hashKeySet: epHash.isSet,
      storeIdMasked: epStore.masked,
      accountNumSet: epAccount.isSet,
      accountNumMasked: epAccount.masked,
      usernameSet: epUser.isSet,
      passwordSet: epPass.isSet,
    },
  };
}

function upsertExtraSetting(
  tx: Conn,
  key: GatewayExtraKey,
  value: unknown,
  isSecret: boolean,
  actorId: string,
  now: number,
): void {
  if (value === null && isSecret) {
    tx.delete(settings).where(eq(settings.key, key)).run();
    return;
  }
  tx.insert(settings)
    .values({ key, value, isSecret, updatedBy: actorId, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value, isSecret, updatedBy: actorId, updatedAt: now },
    })
    .run();
}

export function updateAdminPaymentSettings(
  db: DB,
  actor: StaffUser,
  input: PaymentSettingsUpdateInput,
  meta: { ipAddress?: string | null; now?: number } = {},
): AdminPaymentSettingsDTO {
  const now = meta.now ?? Date.now();
  const changedFields: string[] = [];

  db.transaction((tx) => {
    const publicPatch: Record<string, unknown> = {};
    if (input.cod) {
      publicPatch["payments.cod.enabled"] = input.cod.enabled;
      publicPatch["cod.max_order_value"] = input.cod.maxOrderValue;
      changedFields.push("cod.enabled", "cod.maxOrderValue");
    }
    if (input.jazzcash) {
      publicPatch["payments.jazzcash.enabled"] = input.jazzcash.enabled;
      changedFields.push("jazzcash.enabled");
      upsertExtraSetting(tx, "payments.jazzcash.sandbox", input.jazzcash.sandbox ?? true, false, actor.id, now);
      changedFields.push("jazzcash.sandbox");

      const secretPairs: Array<[GatewayExtraKey, string | null | undefined, string]> = [
        ["payments.jazzcash.merchant_id", input.jazzcash.merchantId, "jazzcash.merchantId"],
        ["payments.jazzcash.password", input.jazzcash.password, "jazzcash.password"],
        ["payments.jazzcash.integrity_salt", input.jazzcash.integritySalt, "jazzcash.integritySalt"],
      ];
      for (const [key, val, fieldName] of secretPairs) {
        if (val === undefined) continue;
        changedFields.push(fieldName);
        upsertExtraSetting(tx, key, val === null ? null : encryptSecret(val), true, actor.id, now);
      }
    }
    if (input.easypaisa) {
      publicPatch["payments.easypaisa.enabled"] = input.easypaisa.enabled;
      changedFields.push("easypaisa.enabled");
      upsertExtraSetting(tx, "payments.easypaisa.sandbox", input.easypaisa.sandbox ?? true, false, actor.id, now);
      changedFields.push("easypaisa.sandbox");

      const secretPairs: Array<[GatewayExtraKey, string | null | undefined, string]> = [
        ["payments.easypaisa.store_id", input.easypaisa.storeId, "easypaisa.storeId"],
        ["payments.easypaisa.hash_key", input.easypaisa.hashKey, "easypaisa.hashKey"],
        ["payments.easypaisa.account_num", input.easypaisa.accountNum, "easypaisa.accountNum"],
        ["payments.easypaisa.username", input.easypaisa.username, "easypaisa.username"],
        ["payments.easypaisa.password", input.easypaisa.password, "easypaisa.password"],
      ];
      for (const [key, val, fieldName] of secretPairs) {
        if (val === undefined) continue;
        changedFields.push(fieldName);
        upsertExtraSetting(tx, key, val === null ? null : encryptSecret(val), true, actor.id, now);
      }
    }

    if (Object.keys(publicPatch).length > 0) {
      setSettings(tx, publicPatch, { updatedBy: actor.id, now });
    }

    // A gateway can't be switched on until all its credentials are saved: otherwise customers
    // could place orders they have no way to pay for (FR-A6.4, FR-P.3).
    const creds = getGatewayCredentials(tx);
    const fields: Record<string, string[]> = {};
    if (input.jazzcash?.enabled && !creds.jazzcash) fields["jazzcash.enabled"] = [t("admin.settings.payments.needsCredentials", { gateway: "JazzCash" })];
    if (input.easypaisa?.enabled && !creds.easypaisa) fields["easypaisa.enabled"] = [t("admin.settings.payments.needsCredentials", { gateway: "Easypaisa" })];
    if (Object.keys(fields).length > 0) throw validationError(fields);

    if (changedFields.length > 0) {
      logActivity(
        tx,
        actor,
        {
          action: "settings.payments.update",
          entityType: "settings",
          entityId: "payments",
          meta: { changedFields },
          ipAddress: meta.ipAddress,
        },
        now,
      );
    }
  });

  return getAdminPaymentSettings(db);
}
