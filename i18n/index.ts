import { en } from "./messages/en";

export type Locale = "en";
export type MessageKey = keyof typeof en;

const catalogs: Record<Locale, Record<MessageKey, string>> = { en };

export const defaultLocale: Locale = "en";

/** Looks up a message and fills `{name}` placeholders: t("errors.rateLimited", { seconds: 30 }). */
export function t(
  key: MessageKey,
  vars?: Record<string, string | number>,
  locale: Locale = defaultLocale,
): string {
  const template = catalogs[locale][key] ?? catalogs.en[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}
