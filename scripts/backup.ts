import "dotenv/config";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { restoreBackup, runBackup } from "../server/lib/backup";
import { env } from "../server/lib/env";

// NFR-9, NFR-14. Cron runs `npm run backup` once a day (docs/DEPLOYMENT.md, Step 10).
//   npm run backup                                  back up the database and uploads
//   npm run backup -- --drill                       back up, restore into a temporary folder, compare, clean up
//   npm run backup:restore -- <file.db.gz> <folder> restore into an empty folder

const { values, positionals } = parseArgs({ allowPositionals: true, options: { drill: { type: "boolean" }, restore: { type: "boolean" } } });
const { databasePath, uploadsDir, backupDir, backupRemote } = env();
const size = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

async function main() {
  if (values.restore) {
    const [file, into] = positionals;
    if (!file || !into) throw new Error("Usage: npm run backup:restore -- <store-YYYY-MM-DD.db.gz> <empty folder>");
    const result = await restoreBackup({ file: path.resolve(file), into: path.resolve(into), remote: backupRemote });
    console.log(`[restore] OK: ${result.tables} tables, ${result.rows.orders ?? 0} orders, ${result.rows.products ?? 0} products → ${into}`);
    console.log(`[restore] To use it: stop the store, set DATA_DIR=${path.resolve(into)} in .env, start the store.`);
    return;
  }

  const backup = await runBackup({ databasePath, uploadsDir, backupDir, remote: backupRemote });
  console.log(`[backup] ${backup.file} (${size(backup.bytes)}, ${backup.tables} tables, ${backup.rows.orders ?? 0} orders)`);
  if (backup.offServer) console.log(`[backup] copied with uploads to ${backupRemote}`);
  else console.warn("[backup] WARNING: BACKUP_REMOTE is empty, so there is no off-server copy and uploads are not backed up.");

  if (values.drill) {
    const into = await mkdtemp(path.join(tmpdir(), "store-restore-drill-"));
    try {
      const restored = await restoreBackup({ file: backup.file, into, remote: backupRemote });
      const different = Object.keys(backup.rows).filter((table) => backup.rows[table] !== restored.rows[table]);
      if (different.length) throw new Error(`Restored row counts differ in: ${different.join(", ")}`);
      console.log(`[drill] OK: restored ${restored.tables} tables with the same row counts, database check passed.`);
    } finally {
      await rm(into, { recursive: true, force: true });
    }
  }
}

main().catch((error: unknown) => {
  console.error(`[backup] FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
