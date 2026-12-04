import Database from "better-sqlite3";

function dbPath(): string {
  return `${process.env.DATA_DIR ?? "./.data"}/store.db`;
}

function openDb(readonly = false): Database.Database {
  const db = new Database(dbPath(), { readonly });
  db.pragma("busy_timeout = 5000");
  if (!readonly) {
    db.pragma("foreign_keys = ON");
  }
  return db;
}

/**
 * Clears IP/account rate-limit buckets before tests so parallel Playwright workers
 * sharing 127.0.0.1 do not trip NFR-7 rate limits unexpectedly.
 */
export function clearRateLimits(prefixes: string[]): void {
  if (prefixes.length === 0) return;
  const db = openDb(false);
  try {
    const stmt = db.prepare("DELETE FROM rate_limits WHERE key LIKE ?");
    for (const prefix of prefixes) {
      stmt.run(prefix);
    }
  } finally {
    db.close();
  }
}

interface NotifyJobRow {
  id: number;
  payload: string;
  created_at: number;
}

interface ParsedNotifyPayload {
  channel?: string;
  event?: string;
  to?: string;
  params?: { code?: string };
  body?: string;
}

/**
 * Polls the SQLite `jobs` queue (`type = 'notify.send'`) for the latest WhatsApp OTP
 * dispatched to `phonePlus92` (FR-7.2 / D7).
 */
export async function readLatestWhatsAppOtp(
  phonePlus92: string,
  timeoutMs = 5000,
  sinceCreatedAt = 0,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    const db = openDb(true);
    try {
      const rows = db
        .prepare(
          `SELECT id, payload, created_at
           FROM jobs
           WHERE type = 'notify.send'
             AND created_at >= ?
             AND json_extract(payload, '$.channel') = 'whatsapp'
             AND json_extract(payload, '$.event') = 'otp'
             AND json_extract(payload, '$.to') = ?
           ORDER BY id DESC
           LIMIT 5`,
        )
        .all(sinceCreatedAt, phonePlus92) as NotifyJobRow[];

      for (const row of rows) {
        const payload = JSON.parse(row.payload) as ParsedNotifyPayload;
        const code = payload.params?.code;
        if (typeof code === "string" && /^\d{6}$/.test(code)) {
          return code;
        }
      }
    } finally {
      db.close();
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for WhatsApp OTP job for ${phonePlus92}`);
}

/**
 * Polls the SQLite `jobs` queue (`type = 'notify.send'`) for the latest password reset
 * URL (email channel) or 6-digit reset OTP (WhatsApp channel).
 */
export async function readLatestPasswordResetUrl(
  emailOrTo: string,
  timeoutMs = 5000,
  sinceCreatedAt = 0,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    const db = openDb(true);
    try {
      const rows = db
        .prepare(
          `SELECT id, payload, created_at
           FROM jobs
           WHERE type = 'notify.send'
             AND created_at >= ?
             AND json_extract(payload, '$.to') = ?
           ORDER BY id DESC
           LIMIT 5`,
        )
        .all(sinceCreatedAt, emailOrTo) as NotifyJobRow[];

      for (const row of rows) {
        const payload = JSON.parse(row.payload) as ParsedNotifyPayload;
        if (payload.event === "password_reset" && typeof payload.body === "string") {
          const match = payload.body.match(/https?:\/\/\S+/);
          if (match) return match[0];
        }
        if (payload.event === "password_reset_otp" && payload.params?.code) {
          return payload.params.code;
        }
      }
    } finally {
      db.close();
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for password reset job for ${emailOrTo}`);
}

export function findUserIdByEmail(email: string): string | null {
  const db = openDb(true);
  try {
    const row = db
      .prepare("SELECT id FROM user WHERE email = ?")
      .get(email.trim().toLowerCase()) as { id: string } | undefined;
    return row?.id ?? null;
  } finally {
    db.close();
  }
}

export interface CleanupDbInput {
  orderNumbers?: string[];
  couponIds?: number[];
  userIds?: string[];
  blacklistPhones?: string[];
}

/**
 * Deletes test DB rows in foreign-key safe order (`PRAGMA foreign_keys = ON`):
 * 1. `orders` (cascades `order_items`, `order_status_history`, `payments`, `coupon_redemptions`)
 * 2. `coupons` (after `coupon_redemptions` cascaded away, since `coupon_id` is `ON DELETE RESTRICT`)
 * 3. `user` (cascades `session`, `account`, `addresses`, `wishlist_items`)
 * 4. `phone_blacklist`
 */
export function cleanupDbRows(input: CleanupDbInput): void {
  const { orderNumbers = [], couponIds = [], userIds = [], blacklistPhones = [] } = input;
  if (
    orderNumbers.length === 0 &&
    couponIds.length === 0 &&
    userIds.length === 0 &&
    blacklistPhones.length === 0
  ) {
    return;
  }

  const db = openDb(false);
  try {
    const run = db.transaction(() => {
      if (orderNumbers.length > 0) {
        const delOrder = db.prepare("DELETE FROM orders WHERE order_number = ?");
        for (const num of orderNumbers) {
          if (num) delOrder.run(num);
        }
      }
      if (couponIds.length > 0) {
        const delCoupon = db.prepare("DELETE FROM coupons WHERE id = ?");
        for (const id of couponIds) {
          if (Number.isInteger(id) && id > 0) delCoupon.run(id);
        }
      }
      if (userIds.length > 0) {
        const delUser = db.prepare("DELETE FROM user WHERE id = ?");
        for (const id of userIds) {
          if (id) delUser.run(id);
        }
      }
      if (blacklistPhones.length > 0) {
        const delBlacklist = db.prepare("DELETE FROM phone_blacklist WHERE phone = ?");
        for (const phone of blacklistPhones) {
          if (phone) delBlacklist.run(phone);
        }
      }
    });
    run();
  } finally {
    db.close();
  }
}

export function findUserIdByPhone(phonePlus92: string): string | null {
  const db = openDb(true);
  try {
    const row = db.prepare("SELECT id FROM user WHERE phone_number = ?").get(phonePlus92) as { id: string } | undefined;
    return row?.id ?? null;
  } finally {
    db.close();
  }
}
