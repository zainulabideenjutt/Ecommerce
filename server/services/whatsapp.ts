import type { NotificationEvent } from "@/shared/notifications";
import { getDb } from "../db/client";
import { env } from "../lib/env";
import { ResendEmailProvider } from "../notify/resend";
import { sendPushToSubscription } from "./push";
import { cloudWhatsAppProvider } from "./whatsapp-settings";

// D7: Store notifications are WhatsApp + Email (no SMS), plus optional Browser Push opt-in alerts.
// Swappable providers allow local dev/testing without paid external gateways.

export interface WhatsAppMessage {
  to: string;
  body: string;
  template?: string;
  params?: Record<string, string>;
}

export interface WhatsAppProvider {
  sendMessage(message: WhatsAppMessage): Promise<void>;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailProvider {
  sendEmail(message: EmailMessage): Promise<void>;
}

export class ConsoleWhatsAppProvider implements WhatsAppProvider {
  readonly sent: WhatsAppMessage[] = [];

  async sendMessage(message: WhatsAppMessage): Promise<void> {
    if (env().nodeEnv === "test") {
      this.sent.push(message);
    } else {
      console.info(`[whatsapp:dev] to=${message.to} template=${message.template ?? "text"} body=${message.body}`);
    }
  }
}

export class ConsoleEmailProvider implements EmailProvider {
  readonly sent: EmailMessage[] = [];

  async sendEmail(message: EmailMessage): Promise<void> {
    if (env().nodeEnv === "test") {
      this.sent.push(message);
    } else {
      console.info(`[email:dev] to=${message.to} subject=${message.subject}\n${message.text}`);
    }
  }
}

let whatsappProvider: WhatsAppProvider | undefined;
let consoleWhatsApp: ConsoleWhatsAppProvider | undefined;
let emailProvider: EmailProvider | undefined;

/**
 * WhatsApp Cloud API when the admin has connected it and switched it on, else the console driver that only logs.
 * Read for every message, so a change in Settings applies at once. A test message doesn't wait for the switch.
 */
export function getWhatsAppProvider({ test = false } = {}): WhatsAppProvider {
  return whatsappProvider ?? cloudWhatsAppProvider(getDb(), { ignoreSwitch: test }) ?? (consoleWhatsApp ??= new ConsoleWhatsAppProvider());
}

export function setWhatsAppProvider(provider: WhatsAppProvider | undefined): void {
  whatsappProvider = provider;
}

/** Resend HTTP API when RESEND_API_KEY is set, else the console driver that only logs. */
export function getEmailProvider(): EmailProvider {
  if (!emailProvider) {
    const { resendApiKey, mailFrom } = env();
    emailProvider = resendApiKey
      ? new ResendEmailProvider(resendApiKey, mailFrom ?? "TotBay <onboarding@resend.dev>")
      : new ConsoleEmailProvider();
  }
  return emailProvider;
}

export function setEmailProvider(provider: EmailProvider | undefined): void {
  emailProvider = provider;
}

// Non-production dev/test helpers for inspecting issued OTPs & password reset tokens
// without an external WhatsApp/SMTP provider. Never retain anything in production.
const devOtps = new Map<string, string>();
const devResetTokens = new Map<string, { url: string; token: string }>();

export function recordDevOtp(phone: string, code: string): void {
  if (env().nodeEnv === "production") return;
  devOtps.set(phone, code);
}

export function getLastDevOtp(phone: string): string | null {
  if (env().nodeEnv === "production") return null;
  return devOtps.get(phone) ?? null;
}

export function clearDevOtps(): void {
  devOtps.clear();
}

export function recordDevResetToken(email: string, data: { url: string; token: string }): void {
  if (env().nodeEnv === "production") return;
  devResetTokens.set(email.toLowerCase(), data);
}

export function getLastDevResetToken(email: string): { url: string; token: string } | null {
  if (env().nodeEnv === "production") return null;
  return devResetTokens.get(email.toLowerCase()) ?? null;
}

export function clearDevResetTokens(): void {
  devResetTokens.clear();
}

export type NotifyChannel = "whatsapp" | "email" | "push";

/** Account messages (OTP, password reset) plus the order events in shared/notifications.ts. */
export type NotifyEvent = "otp" | "password_reset_otp" | "password_reset" | "email_changed" | "test" | NotificationEvent;

export interface NotifySendPayload {
  channel: NotifyChannel;
  event: NotifyEvent;
  to: string;
  subject?: string;
  body: string;
  html?: string;
  template?: string;
  params?: Record<string, string>;
  subscriptionId?: number;
  url?: string;
}

export async function processNotifySendJob(payload: NotifySendPayload): Promise<void> {
  if (payload.channel === "whatsapp") {
    await getWhatsAppProvider({ test: payload.event === "test" }).sendMessage({
      to: payload.to,
      body: payload.body,
      template: payload.template,
      params: payload.params,
    });
    return;
  }
  if (payload.channel === "push") {
    if (!payload.subscriptionId) return;
    await sendPushToSubscription(getDb(), payload.subscriptionId, {
      title: payload.subject ?? "TotBay",
      body: payload.body,
      url: payload.url ?? "/",
      tag: payload.event,
    });
    return;
  }
  await getEmailProvider().sendEmail({
    to: payload.to,
    subject: payload.subject ?? "TotBay notification",
    text: payload.body,
    html: payload.html,
  });
}
