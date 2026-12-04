import type { OnlinePaymentMethod } from "@/shared/payments";
import type { Conn } from "../db/client";
import { getGatewayCredentials, type GatewayCredentials } from "../services/payment-settings";
import { EasypaisaGateway } from "./easypaisa";
import { JazzCashGateway } from "./jazzcash";
import type { PaymentGateway } from "./types";

export * from "./types";

type GatewayFactory = (method: OnlinePaymentMethod, creds: GatewayCredentials) => PaymentGateway | null;

const defaultFactory: GatewayFactory = (method, creds) => {
  if (method === "jazzcash") return creds.jazzcash ? new JazzCashGateway(creds.jazzcash) : null;
  return creds.easypaisa ? new EasypaisaGateway(creds.easypaisa) : null;
};

let factory: GatewayFactory = defaultFactory;

/** The gateway for a method, or null until its credentials are saved (FR-A6.4). */
export function getGateway(db: Conn, method: OnlinePaymentMethod): PaymentGateway | null {
  return factory(method, getGatewayCredentials(db));
}

/** Test helper: swap how gateways are built (e.g. Easypaisa with a fake inquiry fetch). */
export function setGatewayFactory(next: GatewayFactory | undefined): void {
  factory = next ?? defaultFactory;
}
