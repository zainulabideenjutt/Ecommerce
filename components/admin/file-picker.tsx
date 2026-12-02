"use client";

import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type FileReject = "type" | "size";

function check(files: File[], accept: string[], maxSize: number, onFiles: (f: File[]) => void, onReject: (r: FileReject) => void) {
  if (!files.length) return;
  if (files.some((f) => !accept.includes(f.type))) return onReject("type");
  if (files.some((f) => f.size > maxSize)) return onReject("size");
  onFiles(files);
}

type PickerProps = {
  accept: string[];
  maxSize: number;
  onFiles: (files: File[]) => void;
  onReject: (reason: FileReject) => void;
  disabled?: boolean;
};

// A button that opens the file chooser and checks type and size before handing files on.
export function FilePickerButton({
  accept,
  maxSize,
  multiple,
  onFiles,
  onReject,
  disabled,
  variant = "outline",
  children,
}: PickerProps & { multiple?: boolean; variant?: "default" | "outline"; children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept={accept.join(",")}
        multiple={multiple}
        hidden
        onChange={(e) => {
          check([...(e.target.files ?? [])], accept, maxSize, onFiles, onReject);
          e.target.value = "";
        }}
      />
      <Button type="button" variant={variant} disabled={disabled} onClick={() => input.current?.click()}>
        {children}
      </Button>
    </>
  );
}

// Drag-and-drop area for files (desktop). Put a FilePickerButton inside for touch and keyboard.
export function FileDropArea({ accept, maxSize, onFiles, onReject, disabled, className, children }: PickerProps & { className?: string; children: ReactNode }) {
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(e) => {
        if (disabled) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) check([...e.dataTransfer.files], accept, maxSize, onFiles, onReject);
      }}
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-4 py-8 text-center transition-colors",
        over && "border-primary bg-muted",
        className,
      )}
    >
      {children}
    </div>
  );
}
