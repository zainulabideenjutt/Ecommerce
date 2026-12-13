import { z } from "zod";
import { NOTIFICATION_EVENTS, VARIABLE_PATTERN, type NotificationVariable } from "./notifications";
import { pkMobileSchema } from "./phone";

// FR-10.1, D7: automatic WhatsApp messages through Meta's WhatsApp Cloud API. Meta only delivers messages that
// use a template it has approved, so every message the store sends has one template there.

/** One template per order event, plus one for sign-in and password-reset codes. */
export const WHATSAPP_MESSAGES = ["otp", ...NOTIFICATION_EVENTS] as const;
export type WhatsAppMessageKey = (typeof WHATSAPP_MESSAGES)[number];

/** off = the message is switched off in Notifications, so it needs no template. */
export const WHATSAPP_TEMPLATE_STATUSES = ["not_created", "in_review", "approved", "rejected", "paused", "off"] as const;
export type WhatsAppTemplateStatus = (typeof WHATSAPP_TEMPLATE_STATUSES)[number];

export const WHATSAPP_LANGUAGE = "en_US";
/** Meta's limit for the text of a template. */
export const WHATSAPP_BODY_MAX = 1024;

export interface WhatsAppTemplateDTO {
  message: WhatsAppMessageKey;
  /** Template name on WhatsApp; null until it is created. */
  name: string | null;
  status: WhatsAppTemplateStatus;
  /** True when an approved version exists, so customers do get this message (possibly with the previous wording). */
  sending: boolean;
  /** The text in Notifications was changed after this template was created. */
  changed: boolean;
  /** Why it can't be created, or why WhatsApp refused it. */
  problem: string | null;
}

export interface WhatsAppFailureDTO {
  id: number;
  /** Null for a test message. */
  message: WhatsAppMessageKey | null;
  /** Phone with the middle digits hidden. */
  to: string;
  reason: string;
  at: number;
}

export interface AdminWhatsAppDTO {
  connected: boolean;
  enabled: boolean;
  phoneNumberId: string;
  businessAccountId: string;
  accessTokenMasked: string | null;
  /** What WhatsApp reported the last time the connection was checked. */
  displayPhone: string | null;
  verifiedName: string | null;
  checkedAt: number | null;
  templates: WhatsAppTemplateDTO[];
  /** Messages that could not be sent in the last 7 days, newest first. */
  failures: WhatsAppFailureDTO[];
}

export interface WhatsAppTestDTO {
  status: "sending" | "sent" | "failed";
  reason: string | null;
}

const metaId = (message: string) => z.string().trim().regex(/^\d{5,25}$/, message);

export const whatsappConnectionSchema = z.object({
  phoneNumberId: metaId("Enter the Phone number ID from Meta. It is numbers only, and it isn't the phone number."),
  businessAccountId: metaId("Enter the WhatsApp Business Account ID from Meta. It is numbers only."),
  /** Left out or blank = keep the saved token. */
  accessToken: z
    .string()
    .trim()
    .max(1000)
    .refine((v) => !/\s/.test(v), "The access token can't contain spaces.")
    .optional(),
});
export type WhatsAppConnectionInput = z.infer<typeof whatsappConnectionSchema>;

export const whatsappSwitchSchema = z.object({ enabled: z.boolean() });
export const whatsappTestSchema = z.object({ phone: pkMobileSchema });

/** Variable names used in a message, in order, each once. */
export function usedVariables(text: string): NotificationVariable[] {
  return [...new Set([...text.matchAll(VARIABLE_PATTERN)].map((m) => m[1] as NotificationVariable))];
}

/**
 * A saved message as WhatsApp needs it: the store name is written in, because it never changes between customers,
 * and the other variables stay as named parameters.
 */
export function whatsappBody(text: string, storeName: string): string {
  return text
    .replace(VARIABLE_PATTERN, (_whole, name: string) => (name === "store_name" ? storeName : `{{${name}}}`))
    .replace(/\r\n/g, "\n")
    .trim();
}

/** Why WhatsApp would refuse this text, or null when it is fine. */
export function whatsappBodyProblem(body: string): "starts" | "ends" | "long" | null {
  if (body.startsWith("{{")) return "starts";
  if (body.endsWith("}}")) return "ends";
  return body.length > WHATSAPP_BODY_MAX ? "long" : null;
}

export const DEFAULT_WHATSAPP_GREETING = "Assalam-o-Alaikum";
export const DEFAULT_WHATSAPP_PRODUCT_MESSAGE =
  "Assalam-o-Alaikum, I want to buy {name} (Qty: {qty}) for {price}. {url}";

/** Appends a trimmed ?text= pre-filled message to a wa.me URL when non-empty. */
export function buildWhatsAppChatUrl(whatsappUrl: string, message?: string | null): string {
  const trimmed = message?.trim() ?? "";
  if (!trimmed) return whatsappUrl;
  return `${whatsappUrl}?text=${encodeURIComponent(trimmed)}`;
}

/** Fills {name}, {qty}, {price}, and {url} placeholders in the store's WhatsApp order template. */
export function formatWhatsAppProductMessage(
  template: string,
  vars: { name: string; qty?: number | string; price?: string; url?: string },
): string {
  const trimmed = template.trim();
  if (!trimmed) return "";
  const map: Record<string, string> = {
    name: vars.name,
    qty: vars.qty !== undefined ? String(vars.qty) : "1",
    price: vars.price ?? "",
    url: vars.url ?? "",
  };
  return trimmed
    .replace(/\{(name|qty|price|url)\}/gi, (_, key: string) => map[key.toLowerCase()] ?? "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
