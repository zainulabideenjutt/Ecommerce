"use client";

/**
 * Browser-side image resize + WebP conversion before upload so Workers never need sharp.
 * Falls back cleanly to the original File if running outside a browser or if encoding fails.
 */
export async function prepareUploadImage(
  file: File,
  options: { maxWidth?: number; quality?: number } = {},
): Promise<File> {
  if (typeof window === "undefined" || typeof createImageBitmap !== "function" || typeof document === "undefined") {
    return file;
  }
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
    return file;
  }

  const maxWidth = options.maxWidth ?? 1280;
  const quality = options.quality ?? 0.78;

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
    if (!blob || blob.size === 0 || blob.type !== "image/webp") return file;

    const baseName = file.name.replace(/\.[^.]+$/, "") || "image";
    return new File([blob], `${baseName}.webp`, { type: "image/webp", lastModified: file.lastModified });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

/**
 * Decodes an image once in the browser and encodes a WebP variant for each requested width
 * (never upscales above the source image width). Used so Workers serve truly sized WebP files
 * per srcset descriptor without needing sharp.
 */
export async function prepareUploadImageVariants(
  file: File,
  widths: readonly number[],
  options: { maxWidth?: number; quality?: number } = {},
): Promise<Array<{ width: number; file: File }>> {
  if (typeof window === "undefined" || typeof createImageBitmap !== "function" || typeof document === "undefined") {
    return [];
  }
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml" || widths.length === 0) {
    return [];
  }

  const quality = options.quality ?? 0.78;
  const cap = options.maxWidth ?? Math.max(...widths);
  const baseName = file.name.replace(/\.[^.]+$/, "") || "image";

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const out: Array<{ width: number; file: File }> = [];
    const encodedByTarget = new Map<number, File>();

    for (const reqWidth of widths) {
      const targetWidth = Math.max(1, Math.min(reqWidth, cap, bitmap.width));
      const existing = encodedByTarget.get(targetWidth);
      if (existing) {
        out.push({ width: reqWidth, file: existing });
        continue;
      }
      const scale = targetWidth / bitmap.width;
      const targetHeight = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
      if (!blob || blob.size === 0 || blob.type !== "image/webp") continue;
      const variantFile = new File([blob], `${baseName}-${targetWidth}.webp`, {
        type: "image/webp",
        lastModified: file.lastModified,
      });
      encodedByTarget.set(targetWidth, variantFile);
      out.push({ width: reqWidth, file: variantFile });
    }
    return out;
  } catch {
    return [];
  } finally {
    bitmap?.close();
  }
}
