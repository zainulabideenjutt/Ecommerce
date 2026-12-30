"use client";

import * as React from "react";
import { DEFAULT_WHATSAPP_PRODUCT_MESSAGE } from "@/shared/whatsapp-url";

export interface StoreWhatsAppContextValue {
  whatsappUrl: string | null;
  productMessage: string;
}

const StoreWhatsAppContext = React.createContext<StoreWhatsAppContextValue>({
  whatsappUrl: null,
  productMessage: DEFAULT_WHATSAPP_PRODUCT_MESSAGE,
});

export function StoreWhatsAppProvider({
  value,
  children,
}: {
  value: StoreWhatsAppContextValue;
  children: React.ReactNode;
}) {
  return <StoreWhatsAppContext.Provider value={value}>{children}</StoreWhatsAppContext.Provider>;
}

export function useStoreWhatsApp(): StoreWhatsAppContextValue {
  return React.useContext(StoreWhatsAppContext);
}
