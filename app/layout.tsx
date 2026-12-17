import type { Metadata, Viewport } from "next";
import { QueryProvider } from "@/components/query-provider";
import { Toaster } from "@/components/ui/sonner";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getDb } from "@/server/db/client";
import { siteUrl } from "@/server/services/seo";
import { getSettings } from "@/server/services/settings";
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

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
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
