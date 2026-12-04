import { createTransport, type Transporter } from "nodemailer";
import type { EmailMessage, EmailProvider } from "../services/whatsapp";

// FR-10.1: real email through SMTP with Nodemailer (nodemailer.com). Used when SMTP_URL is set; the queue
// retries a send that throws (server/queue/sqlite-queue.ts), so errors are passed up, not swallowed.
export class SmtpEmailProvider implements EmailProvider {
  private readonly transporter: Transporter;

  constructor(
    smtpUrl: string,
    private readonly from: string,
    /** Per-send limit so a stuck SMTP server can't hold a worker. */
    private readonly timeoutMs = 30_000,
  ) {
    this.transporter = createTransport(smtpUrl);
  }

  async sendEmail(message: EmailMessage): Promise<void> {
    await this.transporter.sendMail({
      from: this.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      ...(message.html ? { html: message.html } : {}),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
  }
}
