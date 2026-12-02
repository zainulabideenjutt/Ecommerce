import type { Metadata } from "next";
import { TrackOrder } from "@/components/store/orders/track-order";
import { t } from "@/i18n";

export const metadata: Metadata = {
  title: t("nav.trackYourOrder"),
  robots: { index: false },
};

type TrackPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function TrackOrderRoute({ searchParams }: TrackPageProps) {
  const raw = (await searchParams).number;
  const number = typeof raw === "string" ? raw.slice(0, 20) : "";
  return <TrackOrder defaultNumber={number} />;
}
