import { storeShellEn } from "./messages/store-shell";

export type Locale = "en";
export type StoreMessageKey = keyof typeof storeShellEn;

const catalogs: Record<Locale, Record<StoreMessageKey, string>> = { en: storeShellEn };

export const defaultLocale: Locale = "en";

/** Lightweight lookup for storefront shell/home client components (avoids bundling admin i18n). */
export function t(
  key: StoreMessageKey,
  vars?: Record<string, string | number>,
  locale: Locale = defaultLocale,
): string {
  const template = catalogs[locale][key] ?? catalogs.en[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}
