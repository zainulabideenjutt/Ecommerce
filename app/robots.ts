import type { MetadataRoute } from "next";
import { absoluteUrl, ROBOTS_DISALLOW } from "@/server/services/seo";

// NFR-10.
export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ROBOTS_DISALLOW },
    sitemap: absoluteUrl("/sitemap.xml"),
  };
}
