import { base64ToBytes, FAVICON_ICO_BASE64 } from "@/shared/brand-icons";

const FAVICON_BYTES = base64ToBytes(FAVICON_ICO_BASE64);

export function GET() {
  return new Response(FAVICON_BYTES, {
    status: 200,
    headers: {
      "Content-Type": "image/x-icon",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
