"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FilePickerButton } from "@/components/admin/file-picker";
import { FieldLabel } from "@/components/ui/field";
import { UPLOAD_MAX_BYTES, UPLOAD_TYPES } from "@/shared/images";

// One photo (category image, brand logo): uploads as soon as it's chosen.
export function SingleImagePicker({
  label,
  src,
  onUpload,
  onRemove,
}: {
  label: string;
  src: string | null;
  onUpload: (file: File) => Promise<void>;
  onRemove: () => Promise<void>;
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
          {src ? <img src={src} alt="" width={80} height={80} className="size-full object-cover" /> : <span className="px-2 text-center text-xs text-muted-foreground">No photo</span>}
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
