"use client";

import { trackWhatsAppContact } from "@/client/analytics";
import { t } from "@/i18n/store";
import { buildWhatsAppChatUrl, DEFAULT_WHATSAPP_GREETING } from "@/shared/whatsapp-url";
import { WhatsAppIcon } from "./whatsapp-icon";

/**
 * Floating WhatsApp chat button, bottom right on every store page (FR-1.4 / FR-11.1: reach the store
 * on WhatsApp). Opens a chat with the store's number with the configured greeting already typed (default
 * "Assalam-o-Alaikum"), so the shopper only taps Send. On phones and tablets it floats above the tab bar,
 * or above the product page's buy bar while that shows (--bottom-bar-height, see globals.css). Hidden when
 * no WhatsApp number is set.
 */
export function WhatsAppButton({
  whatsappUrl,
  greeting = DEFAULT_WHATSAPP_GREETING,
}: {
  whatsappUrl: string | null;
  greeting?: string;
}) {
  if (!whatsappUrl) return null;
  const href = buildWhatsAppChatUrl(whatsappUrl, greeting);
  return (
    <div className="fixed right-4 bottom-4 z-30 -translate-y-(--bottom-bar-height) transition-transform duration-200 ease-out max-lg:group-has-[[data-mobile-buybar]:not([inert])]/store:hidden print:hidden lg:right-6 lg:bottom-6">
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t("whatsappFab.label")}
        data-testid="whatsapp-fab"
        onClick={() => trackWhatsAppContact({ source: "floating_button" })}
        className="flex size-13 items-center justify-center rounded-full bg-whatsapp text-whatsapp-foreground shadow-[0_8px_24px_rgb(0_0_0/0.18)] transition-[translate,background-color] duration-200 ease-out hover:-translate-y-0.5 hover:bg-whatsapp-hover focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none lg:size-14"
      >
        <WhatsAppIcon className="size-6.5" />
      </a>
    </div>
  );
}
