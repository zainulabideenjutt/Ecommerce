import type { Metadata, Viewport } from "next";
import { Toaster } from "@/components/ui/toaster";
import { t } from "@/i18n";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: t("store.name"), template: `%s | ${t("store.name")}` },
  description: t("store.tagline"),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#000000",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <Toaster />
      </body>
    </html>
  );
}
