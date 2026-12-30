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

/**
 * Pure-JS EXIF/XMP/comment metadata stripper for JPEG, PNG, and WebP.
 * Prevents customer GPS coordinates and device metadata from leaking in public review/product images.
 * Falls back cleanly to the original bytes on malformed or unsupported structures.
 */
export function stripImageMetadata(input: Uint8Array): Uint8Array {
  try {
    const ext = detectImageType(input);
    if (ext === "jpg") return stripJpegMetadata(input);
    if (ext === "png") return stripPngMetadata(input);
    if (ext === "webp") return stripWebpMetadata(input);
  } catch {
    // Keep original bytes if a malformed container trips the parser.
  }
  return input;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.byteLength;
  }
  return out;
}

function stripJpegMetadata(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [data.subarray(0, 2)]; // SOI
  let i = 2;
  let changed = false;
  while (i + 1 < data.length) {
    if (data[i] !== 0xff) return data;
    while (i + 1 < data.length && data[i + 1] === 0xff) i++;
    if (i + 1 >= data.length) break;
    const marker = data[i + 1]!;
    if (marker === 0xda) {
      parts.push(data.subarray(i)); // SOS + entropy-coded image data to EOF
      return changed ? concatBytes(parts) : data;
    }
    if (marker === 0xd9) {
      parts.push(data.subarray(i, i + 2));
      return changed ? concatBytes(parts) : data;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(data.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > data.length) return data;
    const len = readU16BE(data, i + 2);
    if (len < 2 || i + 2 + len > data.length) return data;
    // Strip APP1 (EXIF/XMP), APP13 (IPTC/Photoshop), and COM (comments).
    if (marker === 0xe1 || marker === 0xed || marker === 0xfe) {
      changed = true;
    } else {
      parts.push(data.subarray(i, i + 2 + len));
    }
    i += 2 + len;
  }
  return changed ? concatBytes(parts) : data;
}

const PNG_DROP_CHUNKS = new Set(["eXIf", "tEXt", "iTXt", "zTXt"]);

function stripPngMetadata(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [data.subarray(0, 8)]; // PNG signature
  let i = 8;
  let changed = false;
  while (i + 12 <= data.length) {
    const len = readU32BE(data, i);
    const type = String.fromCharCode(...data.subarray(i + 4, i + 8));
    const end = i + 12 + len;
    if (end > data.length) return data;
    if (PNG_DROP_CHUNKS.has(type)) {
      changed = true;
    } else {
      parts.push(data.subarray(i, end));
    }
    i = end;
    if (type === "IEND") break;
  }
  return changed ? concatBytes(parts) : data;
}

function readU32LE(data: Uint8Array, offset: number): number {
  return (data[offset]! | (data[offset + 1]! << 8) | (data[offset + 2]! << 16) | (data[offset + 3]! << 24)) >>> 0;
}

function writeU32LE(out: Uint8Array, offset: number, val: number): void {
  out[offset] = val & 0xff;
  out[offset + 1] = (val >>> 8) & 0xff;
  out[offset + 2] = (val >>> 16) & 0xff;
  out[offset + 3] = (val >>> 24) & 0xff;
}

const WEBP_DROP_CHUNKS = new Set(["EXIF", "XMP "]);

function stripWebpMetadata(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [data.subarray(0, 12)]; // RIFF + size + WEBP
  let i = 12;
  let changed = false;
  let hasExif = false;
  let hasXmp = false;
  let vp8xIdx = -1;
  while (i + 8 <= data.length) {
    const fourcc = String.fromCharCode(...data.subarray(i, i + 4));
    const size = readU32LE(data, i + 4);
    const padded = size + (size & 1);
    const end = i + 8 + padded;
    if (end > data.length) return data;
    if (WEBP_DROP_CHUNKS.has(fourcc)) {
      changed = true;
      if (fourcc === "EXIF") hasExif = true;
      if (fourcc === "XMP ") hasXmp = true;
    } else {
      if (fourcc === "VP8X" && size >= 10) {
        vp8xIdx = parts.length;
        parts.push(new Uint8Array(data.subarray(i, end)));
      } else {
        parts.push(data.subarray(i, end));
      }
    }
    i = end;
  }
  if (!changed) return data;
  // Clear EXIF (bit 3) and XMP (bit 2) flags in VP8X header if present.
  if (vp8xIdx >= 0) {
    const vp8x = parts[vp8xIdx]!;
    if (hasExif) vp8x[8] = vp8x[8]! & ~0x08;
    if (hasXmp) vp8x[8] = vp8x[8]! & ~0x04;
  }
  const out = concatBytes(parts);
  writeU32LE(out, 4, out.byteLength - 8);
  return out;
}
