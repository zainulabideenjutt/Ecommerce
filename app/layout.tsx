import type { Metadata, Viewport } from "next";
import { t } from "@/i18n";
import "./globals.css";

export const metadata: Metadata = {
  title: t("store.name"),
  description: t("home.placeholderBody"),
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
