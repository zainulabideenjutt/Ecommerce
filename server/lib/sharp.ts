import sharpModule from "sharp";

// vinext's type stubs (@vinext/types next-external-stubs.d.ts) declare "sharp" as unknown,
// which hides sharp's own types, so the few calls we use are typed here.
export interface SharpPipeline {
  autoOrient(): SharpPipeline;
  resize(options: { width: number; withoutEnlargement: boolean }): SharpPipeline;
  webp(options: { quality: number }): SharpPipeline;
  toBuffer(options: { resolveWithObject: true }): Promise<{ data: Buffer; info: { width: number; height: number } }>;
}

export const sharp = sharpModule as unknown as (
  input: Uint8Array,
  options: { failOn: "none" | "truncated" | "error" | "warning"; limitInputPixels: number },
) => SharpPipeline;
