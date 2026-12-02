import { env } from "./env";

/** Sites allowed to send cookie-authenticated writes: the app URL plus BETTER_AUTH_TRUSTED_ORIGINS (e.g. the phone-testing LAN URL). */
export function trustedOrigins(): string[] {
  return [
    process.env.BETTER_AUTH_URL ?? env().appUrl,
    ...(process.env.BETTER_AUTH_TRUSTED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean),
  ];
}
