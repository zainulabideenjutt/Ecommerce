"use client";

import ExternalLink from "lucide-react/icons/external-link";
import Link from "next/link";
import { useEffect, useState } from "react";
import { adminContentApi } from "@/client/admin-content";
import { RichHtml } from "@/components/store/content/rich-html";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatDate } from "@/shared/format";

/**
 * The body as shoppers will get it: the server cleans it the same way it does on save (NFR-7),
 * so nothing pasted into the editor is ever put on screen unchecked.
 */
export function useCleanedHtml(draft: string, saved: string) {
  const [html, setHtml] = useState(saved);
  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      adminContentApi
        .previewPage(draft)
        .then((res) => {
          if (!stale) setHtml(res.html);
        })
        // Keep the last good preview; saving reports real errors.
        .catch(() => {});
    }, 400);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [draft]);
  return html;
}

const WIDTHS = ["desktop", "mobile"] as const;

// Stitch: "Admin Edit Page". A small copy of /pages/[slug] that follows what is being typed.
export function PagePreview({
  title,
  html,
  address,
  updatedAt,
  liveHref,
}: {
  title: string;
  html: string;
  /** Shown in the mock address bar. */
  address: string;
  updatedAt?: number;
  /** Set once the page is saved and published. */
  liveHref?: string;
}) {
  const [width, setWidth] = useState<(typeof WIDTHS)[number]>("desktop");
  const heading = title.trim() || t("content.ui.preview.untitled");

  return (
    <Card data-testid="page-preview">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle>
          <h2>{t("content.ui.preview.title")}</h2>
        </CardTitle>
        <div role="group" aria-label={t("content.ui.preview.width")} className="inline-flex rounded-lg bg-surface-mid p-1">
          {WIDTHS.map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={width === w}
              onClick={() => setWidth(w)}
              className={cn(
                "inline-flex min-h-11 items-center rounded-md px-3 text-xs font-medium lg:min-h-7",
                width === w ? "bg-surface-lowest text-foreground shadow-card" : "text-muted-foreground",
              )}
            >
              {t(`content.ui.preview.${w}`)}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="rounded-xl bg-surface p-2 sm:p-3">
          <div className={cn("mx-auto overflow-hidden rounded-lg bg-background shadow-card", width === "mobile" && "max-w-[18rem]")}>
            <p className="truncate bg-surface-mid px-3 py-1.5 text-[11px] text-muted-foreground">{address}</p>
            <p className="px-4 py-3 font-brand text-sm tracking-wide uppercase shadow-card">{t("store.name")}</p>
            {/* Scrolls on its own so a long policy doesn't push the other previews away. */}
            <div className="max-h-96 overflow-y-auto px-4 py-4" tabIndex={0} role="region" aria-label={t("content.ui.preview.region")}>
              <p className="truncate text-[11px] text-muted-foreground">
                {t("content.ui.preview.home")} / {heading}
              </p>
              <p className={cn("mt-3 font-heading font-semibold tracking-tight break-words", width === "mobile" ? "text-lg" : "text-2xl")}>{heading}</p>
              {updatedAt ? (
                <p className="mt-1 text-xs text-muted-foreground">{t("content.ui.store.lastUpdated", { date: formatDate(updatedAt) })}</p>
              ) : null}
              <RichHtml html={html} testId="page-preview-body" className="mt-4 text-sm/relaxed break-words [&_h2]:text-base [&_h3]:text-sm" />
            </div>
          </div>
        </div>
        {liveHref ? (
          <Button asChild variant="link" className="self-end px-0">
            <Link href={liveHref} target="_blank">
              {t("content.ui.preview.open")}
              <ExternalLink aria-hidden />
            </Link>
          </Button>
        ) : (
          <p className="text-xs text-muted-foreground">{t("content.ui.preview.notLive")}</p>
        )}
      </CardContent>
    </Card>
  );
}
