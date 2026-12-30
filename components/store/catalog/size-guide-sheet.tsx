"use client";

import * as React from "react";
import Info from "lucide-react/icons/info";
import Ruler from "lucide-react/icons/ruler";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import { formatMeasurement, type PublicSizeGuide, type SizeUnit } from "@/shared/size-guides";

// FR-4.3: the size guide opens over the product (bottom sheet below lg, right panel
// from lg) so the shopper never leaves the page. Stitch: "Product Size Guide Sheet
// (Mobile)" 2afbb18b… and "Product Size Guide Panel (Desktop)" 418057d1….

function useIsDesktop() {
  const [desktop, setDesktop] = React.useState(false);
  React.useEffect(() => {
    const mql = window.matchMedia("(min-width: 1024px)");
    const update = () => setDesktop(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  return desktop;
}

interface SizeGuideSheetProps {
  guide: PublicSizeGuide;
  /** The size the shopper picked on the product (highlighted as "Your pick"). */
  selectedSize?: string | null;
  className?: string;
}

export function SizeGuideSheet({ guide, selectedSize = null, className }: SizeGuideSheetProps) {
  const desktop = useIsDesktop();
  const [unit, setUnit] = React.useState<SizeUnit>("cm");
  const picked = selectedSize?.trim().toLowerCase() ?? null;
  const unitToggle = (
    <ToggleGroup
      type="single"
      value={unit}
      onValueChange={(v) => v && setUnit(v as SizeUnit)}
      aria-label={t("product.sizeGuide.unit")}
      className="shrink-0 rounded-lg bg-surface p-1"
    >
      <ToggleGroupItem value="cm" className="min-h-9 rounded-md border-0 px-3 data-[state=on]:bg-background data-[state=on]:shadow-sm">
        {t("product.sizeGuide.cm")}
      </ToggleGroupItem>
      <ToggleGroupItem value="in" className="min-h-9 rounded-md border-0 px-3 data-[state=on]:bg-background data-[state=on]:shadow-sm">
        {t("product.sizeGuide.inches")}
      </ToggleGroupItem>
    </ToggleGroup>
  );

  return (
    <Sheet>
      <SheetTrigger asChild>
        <button
          type="button"
          className={cn(
            "inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-brand underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 lg:min-h-8",
            className,
          )}
        >
          <Ruler aria-hidden className="size-4" />
          {t("product.sizeChart")}
        </button>
      </SheetTrigger>
      <SheetContent
        side={desktop ? "right" : "bottom"}
        className={cn(
          "gap-0 p-0",
          desktop ? "w-full sm:max-w-[480px] data-[side=right]:sm:max-w-[480px]" : "max-h-[88dvh] rounded-t-2xl",
        )}
      >
        {desktop ? null : <div aria-hidden className="mx-auto mt-3 h-1.5 w-12 shrink-0 rounded-full bg-muted-foreground/25" />}
        <SheetHeader className={cn("px-5", desktop ? "gap-0.5 border-b py-5 pr-14" : "flex-row items-end justify-between gap-3 pt-8 pb-4")}>
          <div className="flex min-w-0 flex-col gap-0.5">
            <SheetTitle className="text-xl font-semibold tracking-tight">{t("product.sizeChart")}</SheetTitle>
            <SheetDescription>{guide.name}</SheetDescription>
          </div>
          {desktop ? null : unitToggle}
        </SheetHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pb-5 lg:pt-5 [&>*]:shrink-0">
          {desktop ? (
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm text-muted-foreground">{t("product.sizeGuide.note")}</span>
              {unitToggle}
            </div>
          ) : null}

          <div className="relative overflow-x-auto rounded-xl border">
            <table className="w-full border-collapse text-sm tabular-nums">
              <thead className="bg-surface text-xs font-semibold text-muted-foreground uppercase lg:normal-case">
                <tr>
                  <th scope="col" className="sticky left-0 bg-surface px-2.5 py-3 text-left sm:px-3">
                    {t("product.sizeGuide.size")}
                  </th>
                  {guide.columns.map((c) => (
                    <th key={c} scope="col" className="px-2 py-3 text-right whitespace-nowrap sm:px-3">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {guide.rows.map((row) => {
                  const mine = picked !== null && row.size.toLowerCase() === picked;
                  return (
                    <tr
                      key={row.size}
                      data-picked={mine || undefined}
                      className={cn("border-t", mine && "bg-brand-soft font-semibold text-brand-soft-foreground")}
                    >
                      <th
                        scope="row"
                        className={cn("sticky left-0 px-2.5 py-3 text-left font-medium whitespace-nowrap sm:px-3", mine ? "bg-brand-soft" : "bg-background")}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          {row.size}
                          {mine ? (
                            <Badge className="h-5 bg-brand px-1.5 text-[0.6875rem] text-brand-foreground">{t("product.sizeGuide.yourPick")}</Badge>
                          ) : null}
                        </span>
                      </th>
                      {guide.columns.map((c, i) => (
                        <td key={c} className="px-2 py-3 text-right sm:px-3">
                          {formatMeasurement(row.values[i] ?? null, unit)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {guide.fitNote ? (
            <p className="flex items-start gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning-soft-foreground">
              <Info aria-hidden className="mt-0.5 size-4 shrink-0" />
              {guide.fitNote}
            </p>
          ) : null}

          {guide.howToMeasureHtml.trim() || guide.image ? (
            <section className="flex flex-col gap-3">
              <h3 className="text-base font-semibold">{t("product.sizeGuide.howToMeasure")}</h3>
              <div className="flex items-center gap-5 rounded-xl border bg-surface p-4">
                {guide.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={guide.image.src}
                    srcSet={guide.image.srcSet}
                    sizes="120px"
                    alt=""
                    className="h-32 w-24 shrink-0 object-contain"
                    loading="lazy"
                  />
                ) : null}
                {guide.howToMeasureHtml.trim() ? (
                  <div
                    className="min-w-0 space-y-2 text-sm/relaxed text-muted-foreground [&_li]:ml-4 [&_ol]:list-decimal [&_strong]:font-semibold [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:space-y-1.5"
                    dangerouslySetInnerHTML={{ __html: guide.howToMeasureHtml }}
                  />
                ) : null}
              </div>
            </section>
          ) : null}
        </div>

        <SheetFooter className="border-t px-5 py-4">
          <SheetClose asChild>
            <Button type="button" size="lg" className="h-12 w-full">
              {t("product.sizeGuide.done")}
            </Button>
          </SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
