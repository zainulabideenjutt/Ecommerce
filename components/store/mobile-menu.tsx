import Link from "next/link";
import Menu from "lucide-react/icons/menu";
import Phone from "lucide-react/icons/phone";
import { Drawer, DrawerClose, DrawerTrigger, SidePanel } from "@/components/ui/drawer";
import { buttonClass } from "@/components/ui/button";
import { displayPhone, telHref } from "@/shared/phone";
import type { PublicStoreConfig } from "@/shared/settings";
import { companyLinks, helpLinks, routes } from "./links";
import { WhatsAppIcon } from "./whatsapp-icon";

const linkClass =
  "flex min-h-12 items-center rounded-(--radius-control) px-3 text-base text-ink no-underline hover:bg-surface";

export function MobileMenu({ config }: { config: PublicStoreConfig }) {
  const { store } = config;
  return (
    <Drawer side="start">
      <DrawerTrigger aria-label="Open menu" className={buttonClass("ghost", "icon", "-ms-2 lg:hidden")}>
        <Menu aria-hidden className="size-6" />
      </DrawerTrigger>
      <SidePanel title="Menu">
        <nav aria-label="Menu" className="flex flex-col gap-6 px-3 py-4">
          <ul className="flex flex-col">
            <li>
              <DrawerClose render={<Link href={routes.home} />} className={linkClass}>
                Home
              </DrawerClose>
            </li>
            <li>
              <DrawerClose render={<Link href={routes.account} />} className={linkClass}>
                Your account
              </DrawerClose>
            </li>
          </ul>

          <div>
            <h2 className="px-3 pb-1 font-sans text-sm font-semibold text-muted">Help</h2>
            <ul className="flex flex-col">
              {helpLinks.map((link) => (
                <li key={link.href}>
                  <DrawerClose render={<Link href={link.href} />} className={linkClass}>
                    {link.label}
                  </DrawerClose>
                </li>
              ))}
            </ul>
          </div>

          {store.whatsappUrl || store.phone ? (
            <div className="flex flex-col gap-2 px-3">
              {store.whatsappUrl ? (
                <a href={store.whatsappUrl} target="_blank" rel="noopener" className={buttonClass("whatsapp", "lg")}>
                  <WhatsAppIcon className="size-5" />
                  Chat on WhatsApp
                </a>
              ) : null}
              {store.phone ? (
                <a href={telHref(store.phone)} className={buttonClass("secondary", "lg")}>
                  <Phone aria-hidden className="size-5" />
                  Call {displayPhone(store.phone)}
                </a>
              ) : null}
            </div>
          ) : null}

          <ul className="flex flex-col border-t border-line pt-3">
            {companyLinks.map((link) => (
              <li key={link.href}>
                <DrawerClose
                  render={<Link href={link.href} />}
                  className="flex min-h-11 items-center px-3 text-sm text-muted no-underline hover:text-ink"
                >
                  {link.label}
                </DrawerClose>
              </li>
            ))}
          </ul>
        </nav>
      </SidePanel>
    </Drawer>
  );
}
