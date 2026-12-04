// Better Auth needs an email on every user. A phone-only account (FR-7.1) gets a random address on a
// reserved domain that is never shown, searched for or mailed.
const PLACEHOLDER_DOMAIN = "@phone.zainwear.invalid";

export const placeholderEmail = (random: string) => `p-${random}${PLACEHOLDER_DOMAIN}`;

export const isPlaceholderEmail = (email: string) => email.toLowerCase().endsWith(PLACEHOLDER_DOMAIN);

/** "" when the account has no real email address. */
export const visibleEmail = (email: string | null | undefined) =>
  email && !isPlaceholderEmail(email) ? email : "";
