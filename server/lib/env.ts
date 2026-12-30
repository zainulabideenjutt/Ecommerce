import path from "node:path";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  APP_URL: z.url().default("http://localhost:3000"),
  DATA_DIR: z.string().min(1).default("./.data"),
  DATABASE_PATH: z.string().min(1).optional(),
  UPLOADS_DIR: z.string().min(1).optional(),
  APP_ENCRYPTION_KEY: z.string().optional(),
  /** SMTP connection URL for Nodemailer, e.g. smtps://user:pass@smtp.example.com:465. Empty = log emails only. */
  SMTP_URL: z.string().optional(),
  /** Resend API key for HTTP transactional email in Cloudflare Workers. Empty = log emails only. */
  RESEND_API_KEY: z.string().optional(),
  /** Optional public R2 custom domain base URL (e.g. https://img.zainwear.pk). */
  R2_PUBLIC_URL: z.string().optional(),
  /** Sender shown on emails, e.g. "Zain Wear <orders@zainwear.pk>". */
  MAIL_FROM: z.string().optional(),
  /** Header our proxy writes the visitor's address to, e.g. "cf-connecting-ip" behind Cloudflare. Empty = last X-Forwarded-For entry. */
  CLIENT_IP_HEADER: z.string().optional(),
  /** Where `npm run backup` keeps its recent copies (default DATA_DIR/backups). */
  BACKUP_DIR: z.string().min(1).optional(),
  /** Off-server copy (NFR-14): an rclone remote such as "r2:store-backups", or a folder on another disk. */
  BACKUP_REMOTE: z.string().optional(),
});

export interface Env {
  nodeEnv: "development" | "test" | "production";
  appUrl: string;
  dataDir: string;
  /** Absolute path to the SQLite file, or ":memory:". Lives outside the deploy folder (NFR-14). */
  databasePath: string;
  /** Absolute path to the uploads folder. Lives outside the deploy folder (NFR-14). */
  uploadsDir: string;
  encryptionKey: string | undefined;
  /** Nodemailer SMTP URL; undefined = console email driver. */
  smtpUrl: string | undefined;
  resendApiKey: string | undefined;
  r2PublicUrl: string | undefined;
  mailFrom: string | undefined;
  clientIpHeader: string | undefined;
  backupDir: string;
  backupRemote: string | undefined;
}

let cached: Env | undefined;

/** Reads and validates environment variables once. */
export function env(): Env {
  if (cached) return cached;
  // Pass NODE_ENV explicitly so Vite statically replaces process.env.NODE_ENV in production builds.
  const raw = schema.parse({
    ...process.env,
    NODE_ENV: process.env.NODE_ENV,
  });
  const dataDir = path.resolve(raw.DATA_DIR);
  cached = {
    nodeEnv: raw.NODE_ENV,
    appUrl: raw.APP_URL,
    dataDir,
    databasePath:
      raw.DATABASE_PATH === ":memory:"
        ? ":memory:"
        : path.resolve(raw.DATABASE_PATH ?? path.join(dataDir, "store.db")),
    uploadsDir: path.resolve(raw.UPLOADS_DIR ?? path.join(dataDir, "uploads")),
    encryptionKey: raw.APP_ENCRYPTION_KEY || undefined,
    smtpUrl: raw.SMTP_URL || undefined,
    resendApiKey: raw.RESEND_API_KEY?.trim() || undefined,
    r2PublicUrl: raw.R2_PUBLIC_URL?.trim() || undefined,
    mailFrom: raw.MAIL_FROM || undefined,
    clientIpHeader: raw.CLIENT_IP_HEADER?.trim().toLowerCase() || undefined,
    backupDir: path.resolve(raw.BACKUP_DIR ?? path.join(dataDir, "backups")),
    backupRemote: raw.BACKUP_REMOTE?.trim() || undefined,
  };
  return cached;
}

/** Test helper: forget the cached env so changed process.env values are re-read. */
export function resetEnvCache(): void {
  cached = undefined;
}
