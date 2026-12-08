import type { NotificationEvent } from "@/shared/notifications";
import { env } from "../lib/env";
import { SmtpEmailProvider } from "../notify/smtp";

// D7: Store notifications are strictly WhatsApp + Email (no SMS).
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
    this.sent.push(message);
    if (env().nodeEnv !== "test") {
      console.info(`[whatsapp:dev] to=${message.to} template=${message.template ?? "text"} body=${message.body}`);
    }
  }
}

export class ConsoleEmailProvider implements EmailProvider {
  readonly sent: EmailMessage[] = [];

  async sendEmail(message: EmailMessage): Promise<void> {
    this.sent.push(message);
    if (env().nodeEnv !== "test") {
      console.info(`[email:dev] to=${message.to} subject=${message.subject}\n${message.text}`);
    }
  }
}

let whatsappProvider: WhatsAppProvider | undefined;
let emailProvider: EmailProvider | undefined;

export function getWhatsAppProvider(): WhatsAppProvider {
  whatsappProvider ??= new ConsoleWhatsAppProvider();
  return whatsappProvider;
}

export function setWhatsAppProvider(provider: WhatsAppProvider | undefined): void {
  whatsappProvider = provider;
}

/** SMTP (Nodemailer) when SMTP_URL is set, else the console driver that only logs. */
export function getEmailProvider(): EmailProvider {
  if (!emailProvider) {
    const { smtpUrl, mailFrom } = env();
    emailProvider = smtpUrl ? new SmtpEmailProvider(smtpUrl, mailFrom ?? "Zain Wear <no-reply@localhost>") : new ConsoleEmailProvider();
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

export type NotifyChannel = "whatsapp" | "email";

/** Account messages (OTP, password reset) plus the order events in shared/notifications.ts. */
export type NotifyEvent = "otp" | "password_reset_otp" | "password_reset" | "email_changed" | NotificationEvent;

export interface NotifySendPayload {
  channel: NotifyChannel;
  event: NotifyEvent;
  to: string;
  subject?: string;
  body: string;
  html?: string;
  template?: string;
  params?: Record<string, string>;
}

export async function processNotifySendJob(payload: NotifySendPayload): Promise<void> {
  if (payload.channel === "whatsapp") {
    await getWhatsAppProvider().sendMessage({
      to: payload.to,
      body: payload.body,
      template: payload.template,
      params: payload.params,
    });
    return;
  }
  await getEmailProvider().sendEmail({
    to: payload.to,
    subject: payload.subject ?? "Zain Wear notification",
    text: payload.body,
    html: payload.html,
  });
}
