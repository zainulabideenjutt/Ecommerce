export const IMAGE_EXTENSIONS = ["jpg", "png", "webp", "avif"] as const;
export type ImageExt = (typeof IMAGE_EXTENSIONS)[number];

const IMAGE_MIME: Record<ImageExt, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  avif: "image/avif",
};

/** Recognises the file from its first bytes; the browser's content type isn't trusted. */
export function detectImageType(data: Uint8Array): ImageExt | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...data.subarray(from, to));
  if (data.length < 12) return null;
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "jpg";
  if (data[0] === 0x89 && ascii(1, 4) === "PNG") return "png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (ascii(4, 8) === "ftyp" && ["avif", "avis"].includes(ascii(8, 12))) return "avif";
  return null;
}

export function imageContentType(ext: ImageExt): string {
  return IMAGE_MIME[ext];
}

function readU16LE(data: Uint8Array, offset: number): number {
  return data[offset]! | (data[offset + 1]! << 8);
}

function readU16BE(data: Uint8Array, offset: number): number {
  return (data[offset]! << 8) | data[offset + 1]!;
}

function readU24LE(data: Uint8Array, offset: number): number {
  return data[offset]! | (data[offset + 1]! << 8) | (data[offset + 2]! << 16);
}

function readU32BE(data: Uint8Array, offset: number): number {
  return ((data[offset]! << 24) | (data[offset + 1]! << 16) | (data[offset + 2]! << 8) | data[offset + 3]!) >>> 0;
}

/**
 * Pure-JS image dimension parser for WebP, PNG, and JPEG so server-side sharp is not required.
 * Falls back to 800x800 when metadata is absent or AVIF boxes vary.
 */
export function readImageDimensions(data: Uint8Array, ext: ImageExt): { width: number; height: number } {
  if (ext === "png" && data.length >= 24) {
    const width = readU32BE(data, 16);
    const height = readU32BE(data, 20);
    if (width > 0 && height > 0) return { width, height };
  }

  if (ext === "webp" && data.length >= 30) {
    const chunk = String.fromCharCode(...data.subarray(12, 16));
    if (chunk === "VP8X" && data.length >= 30) {
      const width = readU24LE(data, 24) + 1;
      const height = readU24LE(data, 27) + 1;
      if (width > 0 && height > 0) return { width, height };
    }
    if (chunk === "VP8 " && data.length >= 30 && data[23] === 0x9d && data[24] === 0x01 && data[25] === 0x2a) {
      const width = readU16LE(data, 26) & 0x3fff;
      const height = readU16LE(data, 28) & 0x3fff;
      if (width > 0 && height > 0) return { width, height };
    }
    if (chunk === "VP8L" && data.length >= 25 && data[20] === 0x2f) {
      const b0 = data[21]!;
      const b1 = data[22]!;
      const b2 = data[23]!;
      const b3 = data[24]!;
      const bits = b0 | (b1 << 8) | (b2 << 16) | (b3 << 24);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      if (width > 0 && height > 0) return { width, height };
    }
  }

  if (ext === "jpg") {
    let i = 2;
    while (i + 9 < data.length) {
      if (data[i] !== 0xff) break;
      const marker = data[i + 1]!;
      if (marker === 0xd9 || marker === 0xda) break;
      const len = readU16BE(data, i + 2);
      if (len < 2) break;
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        const height = readU16BE(data, i + 5);
        const width = readU16BE(data, i + 7);
        if (width > 0 && height > 0) return { width, height };
      }
      i += 2 + len;
    }
  }

  return { width: 800, height: 800 };
}
