import { getDb } from "@/server/db/client";
import { getSettings } from "@/server/services/settings";

export const dynamic = "force-dynamic";

export function GET() {
  const s = getSettings(getDb(), ["store.name", "store.tagline"]);
  const manifest = {
    name: s["store.name"],
    short_name: s["store.name"],
    description: s["store.tagline"],
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#006a63",
    icons: [
      {
        src: "/api/push/icon.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/api/push/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/api/push/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };

  return new Response(JSON.stringify(manifest), {
    status: 200,
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
