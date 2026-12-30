import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { QueryProvider } from "@/components/query-provider";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getUserFromHeaders } from "@/server/auth/middleware";
import { isStaffRole } from "@/server/auth/permissions";
import { REQUEST_PATH_HEADER } from "@/server/auth/request-path";
import { getDb } from "@/server/db/client";
import { siteUrl } from "@/server/services/seo";
import { getSettings } from "@/server/services/settings";
import { buildMetaPixelHeadScript } from "@/shared/analytics";
import "./globals.css";

// NFR-10: the store name and tagline come from Settings; metadataBase makes every
// canonical, og:url and og:image absolute (APP_URL).
export function generateMetadata(): Metadata {
  const s = getSettings(getDb(), ["store.name", "store.tagline"]);
  return {
    metadataBase: new URL(`${siteUrl()}/`),
    title: { default: s["store.name"], template: `%s | ${s["store.name"]}` },
    description: s["store.tagline"] || undefined,
    applicationName: s["store.name"],
    manifest: "/manifest.webmanifest",
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0b" },
  ],
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  // NFR-11: emit Meta Pixel base code directly in SSR <head> (plus <noscript> fallback in <body>)
  // on non-admin, non-staff pages so Meta's automated pixel detector and browsers see it immediately.
  let metaPixelId: string | null = null;
  let metaPixelScript: string | null = null;
  const reqHeaders = await headers().catch(() => null);
  const reqPath = reqHeaders?.get(REQUEST_PATH_HEADER) ?? "";
  const isAdminRoute = reqPath === "/admin" || reqPath.startsWith("/admin/");
  if (!isAdminRoute) {
    const configuredId = getSettings(getDb(), ["analytics.meta_pixel_id"])["analytics.meta_pixel_id"];
    const script = buildMetaPixelHeadScript(configuredId);
    if (configuredId && script) {
      const user = reqHeaders ? await getUserFromHeaders(reqHeaders).catch(() => null) : null;
      if (!isStaffRole(user?.role)) {
        metaPixelId = configuredId;
        metaPixelScript = script;
      }
    }
  }

  const domainVerification = process.env.META_DOMAIN_VERIFICATION || "56vzyuwi6h3hmchmdbxfwtzz76ecur";

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="facebook-domain-verification" content={domainVerification} />
        {metaPixelScript ? <script id="meta-pixel-base" dangerouslySetInnerHTML={{ __html: metaPixelScript }} /> : null}
      </head>
      <body>
        {metaPixelId ? (
          <noscript>
            <img
              height={1}
              width={1}
              style={{ display: "none" }}
              src={`https://www.facebook.com/tr?id=${encodeURIComponent(metaPixelId)}&ev=PageView&noscript=1`}
              alt=""
            />
          </noscript>
        ) : null}
        <QueryProvider>
          <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
            <TooltipProvider>{children}</TooltipProvider>
            {/* Toasts sit above the phone tab bar / product buy bar (see globals.css). */}
            <Toaster
              position="bottom-right"
              closeButton
              offset={{ bottom: "calc(var(--bottom-bar-height, 0px) + 24px)" }}
              mobileOffset={{ bottom: "calc(var(--bottom-bar-height, 0px) + 16px)" }}
            />
          </ThemeProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
