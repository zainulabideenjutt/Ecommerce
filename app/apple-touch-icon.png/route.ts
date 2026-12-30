import { APPLE_ICON_180_BASE64, base64ToBytes } from "@/shared/brand-icons";

const APPLE_ICON_BYTES = base64ToBytes(APPLE_ICON_180_BASE64);

export function GET() {
  return new Response(APPLE_ICON_BYTES, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
