import { inArray } from "drizzle-orm";
import type { Conn } from "../db/client";
import { settings } from "../db/schema";
import { setCurrencyFormat } from "@/shared/money";
import {
  settingDefinitions,
  settingKeys,
  type SettingKey,
  type SettingValue,
  type SettingValues,
} from "@/shared/settings";

// Reads settings, falling back to the default when a row is missing or no longer valid.
export function getSettings<K extends SettingKey>(db: Conn, keys: readonly K[] = settingKeys as K[]) {
  const rows = keys.length
    ? db.select().from(settings).where(inArray(settings.key, [...keys])).all()
    : [];
  const stored = new Map(rows.map((r) => [r.key, r.value]));
  const result = {} as Pick<SettingValues, K>;
  for (const key of keys) {
    const definition = settingDefinitions[key];
    const parsed = stored.has(key) ? definition.schema.safeParse(stored.get(key)) : undefined;
    (result as Record<string, unknown>)[key] = parsed?.success ? parsed.data : definition.default;
  }
  applyCurrencyFormat(result);
  return result;
}

// formatPKR on the server follows the saved currency format (FR-A6.2): applied whenever it is read or saved.
function applyCurrencyFormat(values: Partial<SettingValues>): void {
  const format = values["store.currency_format"];
  if (format) setCurrencyFormat(format);
}

export function getSetting<K extends SettingKey>(db: Conn, key: K): SettingValue<K> {
  return getSettings(db, [key])[key];
}

// Validates and stores settings. Throws (ZodError) on an invalid value.
export function setSettings(
  db: Conn,
  values: Partial<SettingValues>,
  options: { updatedBy?: string | null; now?: number } = {},
): void {
  const now = options.now ?? Date.now();
  const entries = Object.entries(values) as [SettingKey, unknown][];
  const parsed = entries.map(([key, value]) => {
    const definition = settingDefinitions[key];
    if (!definition) throw new Error(`Unknown setting: ${key}`);
    return [key, definition.schema.parse(value)] as const;
  });
  db.transaction((tx) => {
    for (const [key, value] of parsed) {
      tx.insert(settings)
        .values({ key, value, updatedBy: options.updatedBy ?? null, createdAt: now, updatedAt: now })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value, updatedBy: options.updatedBy ?? null, updatedAt: now },
        })
        .run();
    }
  });
  applyCurrencyFormat(Object.fromEntries(parsed) as Partial<SettingValues>);
}
