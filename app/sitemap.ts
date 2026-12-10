import type { MetadataRoute } from "next";
import { getDb } from "@/server/db/client";
import { listSitemapUrls } from "@/server/services/seo";

// NFR-10: built per request so new products appear straight away.
export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  return listSitemapUrls(getDb());
}
