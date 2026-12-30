import { base64ToBytes, OG_IMAGE_1200X630_BASE64 } from "@/shared/brand-icons";

const OG_IMAGE_BYTES = base64ToBytes(OG_IMAGE_1200X630_BASE64);

export function GET() {
  return new Response(OG_IMAGE_BYTES, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
