import { spawn } from "node:child_process";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { cp, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { createGunzip, createGzip } from "node:zlib";
import Database from "better-sqlite3";

// Daily backups of the database and the uploads folder, and getting them back (NFR-9, NFR-14).
// The database is copied with SQLite's online backup, so the store keeps running; copying store.db by
// hand would miss changes that are still in the -wal file.

export const KEEP_LOCAL_DAYS = 7;
export const KEEP_REMOTE_DAYS = 30;
const DAY_MS = 86_400_000;
const FILE_PATTERN = /^store-(\d{4}-\d{2}-\d{2})\.db\.gz$/;

/** "r2:bucket" is an rclone remote; "/mnt/usb/backups" or "./x" is a folder. */
const isRclone = (remote: string) => /^[A-Za-z0-9][\w .@+-]+:/.test(remote);

function rclone(...args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("rclone", args, { stdio: ["ignore", "inherit", "inherit"] });
    child.on("error", (e) =>
      reject((e as NodeJS.ErrnoException).code === "ENOENT" ? new Error("rclone isn't installed (sudo apt install rclone).") : e),
    );
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`rclone ${args[0]} failed (exit ${code})`))));
  });
}

export interface DatabaseCheck {
  tables: number;
  rows: Record<string, number>;
}

/** Throws when SQLite finds damage or broken links between tables; returns the row count per table. */
export function checkDatabase(file: string): DatabaseCheck {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const integrity = db.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") throw new Error(`Database check failed: ${String(integrity)}`);
    const broken = db.pragma("foreign_key_check") as unknown[];
    if (broken.length) throw new Error(`Database check failed: ${broken.length} broken links between tables.`);
    const names = db
      .prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name")
      .pluck()
      .all() as string[];
    const rows: Record<string, number> = {};
    for (const name of names) rows[name] = db.prepare(`select count(*) from "${name.replaceAll('"', '""')}"`).pluck().get() as number;
    return { tables: names.length, rows };
  } finally {
    db.close();
  }
}

async function oldBackups(dir: string, keepDays: number, now: number): Promise<string[]> {
  const files = await readdir(dir).catch(() => []);
  return files.filter((f) => {
    const day = FILE_PATTERN.exec(f)?.[1];
    return day !== undefined && now - Date.parse(day) > keepDays * DAY_MS;
  });
}

export interface BackupOptions {
  databasePath: string;
  uploadsDir: string;
  backupDir: string;
  remote?: string;
  now?: number;
}

export interface BackupResult extends DatabaseCheck {
  file: string;
  bytes: number;
  /** False when there is no off-server copy: the backup would be lost with the server. */
  offServer: boolean;
}

export async function runBackup({ databasePath, uploadsDir, backupDir, remote, now = Date.now() }: BackupOptions): Promise<BackupResult> {
  if (!existsSync(databasePath)) throw new Error(`No database at ${databasePath}`);
  await mkdir(backupDir, { recursive: true, mode: 0o700 }); // holds customer data
  const file = path.join(backupDir, `store-${new Date(now).toISOString().slice(0, 10)}.db.gz`);
  const copy = path.join(backupDir, `.copy-${process.pid}.db`);
  let check: DatabaseCheck;
  try {
    const live = new Database(databasePath, { fileMustExist: true });
    try {
      live.pragma("busy_timeout = 10000");
      await live.backup(copy);
    } finally {
      live.close();
    }
    check = checkDatabase(copy);
    // Written next to the final name first: an interrupted run never leaves a half backup under it.
    await pipeline(createReadStream(copy), createGzip({ level: 9 }), createWriteStream(`${file}.part`, { mode: 0o600 }));
    await rename(`${file}.part`, file);
  } finally {
    for (const f of [copy, `${copy}-wal`, `${copy}-shm`, `${file}.part`]) await rm(f, { force: true });
  }

  if (remote) {
    // Uploads are only ever added: a photo deleted by mistake can still be recovered.
    if (isRclone(remote)) {
      const base = remote.replace(/\/+$/, "");
      const at = (dir: string) => (base.endsWith(":") ? `${base}${dir}` : `${base}/${dir}`);
      await rclone("copy", file, at("db"));
      if (existsSync(uploadsDir)) await rclone("copy", uploadsDir, at("uploads"));
      await rclone("delete", at("db"), "--min-age", `${KEEP_REMOTE_DAYS}d`);
    } else {
      const db = path.join(remote, "db");
      await mkdir(db, { recursive: true, mode: 0o700 });
      await cp(file, path.join(db, path.basename(file)));
      if (existsSync(uploadsDir)) {
        await cp(uploadsDir, path.join(remote, "uploads"), { recursive: true, force: false, errorOnExist: false });
      }
      for (const f of await oldBackups(db, KEEP_REMOTE_DAYS, now)) await rm(path.join(db, f));
    }
  }
  for (const f of await oldBackups(backupDir, KEEP_LOCAL_DAYS, now)) await rm(path.join(backupDir, f));
  return { ...check, file, bytes: (await stat(file)).size, offServer: Boolean(remote) };
}

export interface RestoreOptions {
  /** A store-YYYY-MM-DD.db.gz on this computer. */
  file: string;
  /** Folder that gets store.db and uploads/. Must not already hold a database. */
  into: string;
  /** Folder or rclone remote with the uploads (the backup's remote). */
  remote?: string;
}

/** Never overwrites a live store: it fills an empty folder, which the owner then points DATA_DIR at. */
export async function restoreBackup({ file, into, remote }: RestoreOptions): Promise<DatabaseCheck & { database: string }> {
  const database = path.join(into, "store.db");
  if (existsSync(database)) throw new Error(`${database} already exists. Restore into an empty folder.`);
  await mkdir(into, { recursive: true, mode: 0o700 });
  try {
    await pipeline(createReadStream(file), createGunzip(), createWriteStream(database, { mode: 0o600, flags: "wx" }));
    const check = checkDatabase(database);
    const uploads = path.join(into, "uploads");
    if (remote && isRclone(remote)) {
      const base = remote.replace(/\/+$/, "");
      await rclone("copy", base.endsWith(":") ? `${base}uploads` : `${base}/uploads`, uploads);
    } else if (remote && existsSync(path.join(remote, "uploads"))) {
      await cp(path.join(remote, "uploads"), uploads, { recursive: true });
    }
    return { ...check, database };
  } catch (error) {
    await rm(database, { force: true });
    throw error;
  }
}
