// Pure WhatsApp URL helpers with zero Zod dependency so storefront shell client components
// do not pull Zod into the initial home page bundle.

export const DEFAULT_WHATSAPP_GREETING = "Assalam-o-Alaikum";
export const DEFAULT_WHATSAPP_PRODUCT_MESSAGE =
  "Assalam-o-Alaikum, I want to buy {name} (Qty: {qty}) for {price}. {url}";

/** Appends a trimmed ?text= pre-filled message to a wa.me URL when non-empty. */
export function buildWhatsAppChatUrl(whatsappUrl: string, message?: string | null): string {
  const trimmed = message?.trim() ?? "";
  if (!trimmed) return whatsappUrl;
  return `${whatsappUrl}?text=${encodeURIComponent(trimmed)}`;
}

/** Fills {name}, {qty}, {price}, and {url} placeholders in the store's WhatsApp order template. */
export function formatWhatsAppProductMessage(
  template: string,
  vars: { name: string; qty?: number | string; price?: string; url?: string },
): string {
  const trimmed = template.trim();
  if (!trimmed) return "";
  const map: Record<string, string> = {
    name: vars.name,
    qty: vars.qty !== undefined ? String(vars.qty) : "1",
    price: vars.price ?? "",
    url: vars.url ?? "",
  };
  return trimmed
    .replace(/\{(name|qty|price|url)\}/gi, (_, key: string) => map[key.toLowerCase()] ?? "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
