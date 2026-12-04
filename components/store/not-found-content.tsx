import Link from "next/link";
import { SearchForm } from "@/components/search-form";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

export function NotFoundContent() {
  return (
    <section className="mx-auto max-w-xl px-4 py-16 text-center sm:py-24">
      <p className="text-sm font-semibold text-muted-foreground">404</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">{t("notFound.title")}</h1>
      <p className="mt-3 text-muted-foreground">{t("notFound.body")}</p>
      <SearchForm action="/search" label="Search products" placeholder="Search tracksuits…" className="mx-auto mt-8 max-w-sm text-start" />
      <Button asChild className="mt-4">
        <Link href="/">{t("notFound.cta")}</Link>
      </Button>
    </section>
  );
}
