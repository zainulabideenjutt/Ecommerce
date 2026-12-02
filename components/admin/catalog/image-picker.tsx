"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { FilePickerButton } from "@/components/admin/file-picker";
import { FieldLabel } from "@/components/ui/field";
import { UPLOAD_MAX_BYTES, UPLOAD_TYPES } from "@/shared/images";

// One photo (category image, brand logo): uploads as soon as it's chosen (edit mode).
export function SingleImagePicker({
  label,
  src,
  onUpload,
  onRemove,
  emptyLabel = "No photo",
}: {
  label: string;
  src: string | null;
  onUpload: (file: File) => Promise<void>;
  onRemove: () => Promise<void>;
  emptyLabel?: string;
}) {
  const [busy, setBusy] = useState<null | "upload" | "remove">(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: "upload" | "remove", work: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <FieldLabel asChild>
        <span>{label}</span>
      </FieldLabel>
      <div className="flex items-center gap-4">
        <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted">
          {src ? <img src={src} alt="" width={80} height={80} className="size-full object-cover" /> : <span className="px-2 text-center text-xs text-muted-foreground">{emptyLabel}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <FilePickerButton
            accept={UPLOAD_TYPES}
            maxSize={UPLOAD_MAX_BYTES}
            onFiles={(files) => run("upload", () => onUpload(files[0]!))}
            onReject={() => setError("Choose a JPG, PNG, WebP or AVIF photo under 15 MB.")}
            disabled={busy !== null}
          >
            {busy === "upload" ? "Uploading…" : src ? "Replace photo" : "Upload photo"}
          </FilePickerButton>
          {src ? (
            <Button type="button" variant="ghost" disabled={busy !== null} onClick={() => run("remove", onRemove)}>
              {busy === "remove" ? "Removing…" : "Remove"}
            </Button>
          ) : null}
        </div>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}

// Local-preview image picker for create forms: lets the admin pick a photo BEFORE saving.
export function DraftImagePicker({
  label,
  file,
  onChange,
  disabled,
  emptyLabel = "No photo",
}: {
  label: string;
  file: File | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
  emptyLabel?: string;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <div className="flex flex-col gap-2">
      <FieldLabel asChild>
        <span>{label}</span>
      </FieldLabel>
      <div className="flex items-center gap-4">
        <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted">
          {preview ? (
            <img src={preview} alt="" width={80} height={80} className="size-full object-cover" />
          ) : (
            <span className="px-2 text-center text-xs text-muted-foreground">{emptyLabel}</span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <FilePickerButton
            accept={UPLOAD_TYPES}
            maxSize={UPLOAD_MAX_BYTES}
            onFiles={(files) => {
              setError(null);
              onChange(files[0] ?? null);
            }}
            onReject={() => setError("Choose a JPG, PNG, WebP or AVIF photo under 15 MB.")}
            disabled={disabled}
          >
            {file ? "Change photo" : "Choose photo"}
          </FilePickerButton>
          {file ? (
            <Button type="button" variant="ghost" disabled={disabled} onClick={() => onChange(null)}>
              Remove
            </Button>
          ) : null}
        </div>
      </div>
      {file ? <p className="truncate text-xs text-muted-foreground">{file.name} — uploads automatically when you save.</p> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
