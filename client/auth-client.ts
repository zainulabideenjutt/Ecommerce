import { adminClient, phoneNumberClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { ac, roles } from "@/server/auth/permissions";

// Better Auth React client (www.better-auth.com/docs/concepts/client). Same origin, so no baseURL.
export const authClient = createAuthClient({
  plugins: [adminClient({ ac, roles }), phoneNumberClient()],
});
