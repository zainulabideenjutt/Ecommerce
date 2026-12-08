"use client";

import FileText from "lucide-react/icons/file-text";
import FileUp from "lucide-react/icons/file-up";
import LoaderCircle from "lucide-react/icons/loader-circle";
import X from "lucide-react/icons/x";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { adminFetch, ApiError } from "@/client/admin-api";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { IMPORT_MAX_BYTES, type ProductImportSummary } from "@/shared/product-import";

const sizeText = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

// FR-A2.5: pick or drop a CSV, then "Start import". The server queues it; the history
// below refreshes until the job finishes. CSV types differ between systems, so the
// file is checked by its .csv name and size (the server checks again).
export function ProductImportUpload() {
  const router = useRouter();
  const inputId = useId();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  function choose(files: FileList | null | undefined) {
    const f = files?.[0];
    if (!f) return;
    if (!/\.csv$/i.test(f.name)) return setError(t("productImport.ui.notCsv"));
    if (f.size > IMPORT_MAX_BYTES) return setError(t("productImport.ui.tooBig"));
    setError(null);
    setFile(f);
  }

  async function start() {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      await adminFetch<ProductImportSummary>("/products/import", { body });
      toast.success(t("productImport.ui.started"));
      setFile(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? (e.fields.file?.[0] ?? e.message) : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          choose(e.dataTransfer.files);
        }}
        className={cn(
          "flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-10 text-center transition-colors",
          over ? "border-brand bg-brand-container/30" : "border-border bg-surface/40",
        )}
        data-testid="import-dropzone"
      >
        <span aria-hidden className="grid size-11 place-items-center rounded-full bg-surface-mid text-muted-foreground">
          <FileUp className="size-5" />
        </span>
        <p className="text-sm">
          {t("productImport.ui.drop")}{" "}
          <label htmlFor={inputId} className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-brand underline-offset-4 hover:underline lg:min-h-0">
            {t("productImport.ui.choose")}
          </label>
          <input
            id={inputId}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            data-testid="import-file"
            onChange={(e) => {
              choose(e.target.files);
              e.target.value = "";
            }}
          />
        </p>
        <p className="text-xs text-muted-foreground">{t("productImport.ui.limits")}</p>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {file ? (
          <span className="inline-flex min-w-0 items-center gap-2 rounded-lg border border-border bg-surface-lowest py-1 pr-1 pl-3 text-sm">
            <FileText aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate font-medium" data-testid="import-file-name">
              {file.name}
            </span>
            <span className="shrink-0 text-muted-foreground">· {sizeText(file.size)}</span>
            <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0 lg:size-8" aria-label={t("productImport.ui.removeFile", { name: file.name })} onClick={() => setFile(null)}>
              <X aria-hidden />
            </Button>
          </span>
        ) : (
          <span />
        )}
        <Button type="button" className="h-11 sm:min-w-36 lg:h-10" disabled={!file || busy} onClick={start} data-testid="import-start">
          {busy ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
          {busy ? t("productImport.ui.starting") : t("productImport.ui.start")}
        </Button>
      </div>
    </div>
  );
}

/** Refreshes the page every 2 seconds while an import is still waiting or running. */
export function ImportAutoRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => router.refresh(), 2000);
    return () => clearInterval(id);
  }, [active, router]);
  return null;
}
