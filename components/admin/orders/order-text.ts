import { t } from "@/i18n";
import type { OrderStatus } from "@/shared/orders";
import type { PaymentMethod } from "@/shared/settings";

// Display labels shared by admin order screens (same wording as the storefront and invoice).
export const paymentMethodText = (m: PaymentMethod) => t(`orders.server.payment.${m}`);
export const statusText = (s: OrderStatus) => t(`orders.server.status.${s}`);
export const viaText = (v: "call" | "whatsapp") => t(v === "call" ? "adminOrders.ui.via.call" : "adminOrders.ui.via.whatsapp");

/** wa.me link for a stored +92 number (digits only, no plus). */
export const whatsappHref = (phone: string) => `https://wa.me/${phone.replace(/\D/g, "")}`;
