// WebP sizes written by the image.process job (NFR-4). A stored image has a base key;
// each size lives at `${key}-${width}.webp` under /uploads.
export const IMAGE_SIZES = {
  product: [320, 640, 1024],
  category: [320, 640],
  brand: [320],
  banner: [640, 1280, 1920],
  bannerMobile: [375, 768],
  logo: [160, 320],
  sizeGuide: [480, 960],
} as const;
export type ImageTarget = keyof typeof IMAGE_SIZES;

export interface ImageSources {
  src: string;
  srcSet: string;
}

export const UPLOAD_MAX_BYTES = 15 * 1024 * 1024;
export const UPLOAD_MAX_FILES = 10;
export const PRODUCT_MAX_IMAGES = 12;
export const UPLOAD_ACCEPT = "image/jpeg,image/png,image/webp,image/avif";
export const UPLOAD_TYPES = UPLOAD_ACCEPT.split(",");

export function imageUrl(key: string, width: number): string {
  return `/uploads/${key}-${width}.webp`;
}

/** src + srcset for an <img>. `sizes` is up to the page. */
export function imageSources(key: string, target: ImageTarget = "product") {
  const widths = IMAGE_SIZES[target];
  return {
    src: imageUrl(key, widths[Math.min(1, widths.length - 1)]!),
    srcSet: widths.map((w) => `${imageUrl(key, w)} ${w}w`).join(", "),
  };
}
