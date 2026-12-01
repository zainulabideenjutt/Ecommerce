import { t } from "@/i18n";

// Placeholder until Phase 1 builds the real storefront shell.
export default function Home() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-12">
      <section className="w-full max-w-md text-center">
        <p className="text-sm font-semibold uppercase tracking-wide text-slate-500">
          {t("store.name")}
        </p>
        <h1 className="mt-3 text-2xl font-semibold text-slate-900 sm:text-3xl">
          {t("home.placeholderTitle")}
        </h1>
        <p className="mt-3 text-base leading-7 text-slate-600">{t("home.placeholderBody")}</p>
      </section>
    </main>
  );
}
