import Link from "next/link";
import Menu from "lucide-react/icons/menu";
import Phone from "lucide-react/icons/phone";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { t } from "@/i18n";
import { displayPhone, telHref } from "@/shared/phone";
import type { PublicStoreConfig } from "@/shared/settings";
import type { StorefrontCategory } from "@/shared/storefront";
import { companyLinks, helpLinks, routes } from "./links";
import { WhatsAppIcon } from "./whatsapp-icon";

const linkClass =
  "flex min-h-11 items-center rounded-md px-3 text-sm font-medium transition-colors hover:bg-muted";

export function MobileMenu({
  config,
  categories = [],
}: {
  config: PublicStoreConfig;
  categories?: StorefrontCategory[];
}) {
  const { store } = config;
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t("menu.open")} className="-ms-2 lg:hidden">
          <Menu aria-hidden className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="gap-0 p-0 data-[side=left]:w-[min(20rem,88vw)]">
        <SheetHeader className="flex-row items-center justify-between gap-2 border-b pe-14">
          <SheetTitle>{t("menu.title")}</SheetTitle>
          <ThemeToggle />
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <nav aria-label={t("menu.title")} className="flex flex-col gap-6 px-3 py-4">
            <ul className="flex flex-col">
              <li>
                <SheetClose asChild>
                  <Link href={routes.home} className={linkClass}>
                    {t("nav.home")}
                  </Link>
                </SheetClose>
              </li>
              <li>
                <SheetClose asChild>
                  <Link href={routes.account} className={linkClass}>
                    {t("nav.account")}
                  </Link>
                </SheetClose>
              </li>
            </ul>

            {categories.length > 0 ? (
              <div>
                <h2 className="px-3 pb-1 text-xs font-medium text-muted-foreground">{t("nav.categories")}</h2>
                <ul className="flex flex-col">
                  {categories.map((cat) => (
                    <li key={cat.id}>
                      <SheetClose asChild>
                        <Link href={`/${cat.slug}`} className={`${linkClass} justify-between gap-2`}>
                          <span className="truncate">{cat.name}</span>
                          {cat.productCount > 0 ? (
                            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                              {cat.productCount}
                            </span>
                          ) : null}
                        </Link>
                      </SheetClose>
                      {cat.children && cat.children.length > 0 ? (
                        <ul className="ms-3 flex flex-col border-s border-border ps-2">
                          {cat.children.map((sub) => (
                            <li key={sub.id}>
                              <SheetClose asChild>
                                <Link
                                  href={`/${sub.slug}`}
                                  className="flex min-h-11 items-center justify-between gap-2 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                                >
                                  <span className="truncate">{sub.name}</span>
                                  {sub.productCount > 0 ? (
                                    <span className="shrink-0 text-xs tabular-nums">{sub.productCount}</span>
                                  ) : null}
                                </Link>
                              </SheetClose>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div>
              <h2 className="px-3 pb-1 text-xs font-medium text-muted-foreground">{t("menu.help")}</h2>
              <ul className="flex flex-col">
                {helpLinks.map((link) => (
                  <li key={link.href}>
                    <SheetClose asChild>
                      <Link href={link.href} className={linkClass}>
                        {t(link.labelKey)}
                      </Link>
                    </SheetClose>
                  </li>
                ))}
              </ul>
            </div>

            {store.whatsappUrl || store.phone ? (
              <div className="flex flex-col gap-2 px-3">
                {store.whatsappUrl ? (
                  <Button asChild>
                    <a href={store.whatsappUrl} target="_blank" rel="noopener">
                      <WhatsAppIcon className="size-4" />
                      {t("menu.chatWhatsapp")}
                    </a>
                  </Button>
                ) : null}
                {store.phone ? (
                  <Button variant="outline" asChild>
                    <a href={telHref(store.phone)}>
                      <Phone aria-hidden />
                      {t("menu.callPhone", { phone: displayPhone(store.phone) })}
                    </a>
                  </Button>
                ) : null}
              </div>
            ) : null}

            <ul className="flex flex-col border-t pt-3">
              {companyLinks.map((link) => (
                <li key={link.href}>
                  <SheetClose asChild>
                    <Link
                      href={link.href}
                      className="flex min-h-11 items-center px-3 text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {t(link.labelKey)}
                    </Link>
                  </SheetClose>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </SheetContent>
    </Sheet>
  );
}
