import type { EmailMessage, EmailProvider } from "../services/whatsapp";

/**
 * HTTP transactional email via Resend (https://resend.com/docs/api-reference/emails/send-email)
 * for Cloudflare Workers, where TCP SMTP is unavailable. Throws on non-2xx so the queue retries.
 */
export class ResendEmailProvider implements EmailProvider {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly timeoutMs = 15_000,
  ) {}

  async sendEmail(message: EmailMessage): Promise<void> {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      throw new Error(`Resend API error ${res.status}${detail ? `: ${detail}` : ""}`);
    }
  }
}
