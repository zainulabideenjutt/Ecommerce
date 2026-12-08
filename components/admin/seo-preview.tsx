import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { t } from "@/i18n";

export interface SeoListing {
  /** The site's own host, from APP_URL. */
  host: string;
  /** Path segments after the host, e.g. ["pages", "shipping-policy"]. */
  path: string[];
  /** The SEO title, or the name when that is empty. The store name is added as the site does. */
  title: string;
  description: string;
}

/** The browser/search title the storefront sends (app/layout.tsx title template). */
export const fullTitle = (title: string) => `${title} | ${t("store.name")}`;

// Stitch: "Admin Edit Page". How the link may look in a search result; search engines can still reword it.
export function SearchResultPreview({ listing, note }: { listing: SeoListing; note?: string }) {
  return (
    <Card data-testid="search-preview">
      <CardHeader>
        <CardTitle>
          <h2>{t("seo.preview.searchTitle")}</h2>
        </CardTitle>
        <CardDescription>{note ?? t("seo.preview.searchHint")}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex min-w-0 flex-col gap-1 rounded-lg bg-surface p-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-foreground font-brand text-[11px] text-background">
              {t("store.name").charAt(0)}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="truncate text-xs font-medium">{t("store.name")}</span>
              <span className="truncate text-xs text-muted-foreground">{[listing.host, ...listing.path].join(" › ")}</span>
            </span>
          </div>
          <p className="line-clamp-2 text-base font-medium break-words text-brand">{fullTitle(listing.title)}</p>
          <p className="line-clamp-2 text-sm break-words text-muted-foreground">{listing.description}</p>
        </div>
      </CardContent>
    </Card>
  );
}

// WhatsApp and Facebook read the same title and description. No picture is sent yet (NFR-10, Open Graph).
export function ShareCardPreview({ listing }: { listing: SeoListing }) {
  return (
    <Card data-testid="share-preview">
      <CardHeader>
        <CardTitle>
          <h2>{t("seo.preview.shareTitle")}</h2>
        </CardTitle>
        <CardDescription>{t("seo.preview.shareHint")}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex min-w-0 flex-col gap-1 rounded-lg border-s-4 border-brand bg-surface p-4">
          <p className="line-clamp-2 text-sm font-semibold break-words">{fullTitle(listing.title)}</p>
          <p className="line-clamp-2 text-sm break-words text-muted-foreground">{listing.description}</p>
          <p className="truncate text-xs text-muted-foreground uppercase">{listing.host}</p>
        </div>
      </CardContent>
    </Card>
  );
}
