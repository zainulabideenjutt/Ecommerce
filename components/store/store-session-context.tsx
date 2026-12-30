"use client";

import * as React from "react";

export interface StoreSessionInfo {
  userId: string | null;
  role: string | null;
  hasProvider: boolean;
}

const DEFAULT_SESSION: StoreSessionInfo = {
  userId: null,
  role: null,
  hasProvider: false,
};

const StoreSessionContext = React.createContext<StoreSessionInfo>(DEFAULT_SESSION);

/**
 * Supplies server-resolved auth identity to storefront shell client components so they do not
 * import `better-auth/react` or fire `/api/auth/get-session` on anonymous storefront page loads.
 */
export function StoreSessionProvider({
  userId,
  role,
  children,
}: {
  userId: string | null;
  role: string | null;
  children: React.ReactNode;
}) {
  const value = React.useMemo<StoreSessionInfo>(
    () => ({ userId, role, hasProvider: true }),
    [userId, role],
  );
  return <StoreSessionContext.Provider value={value}>{children}</StoreSessionContext.Provider>;
}

export function useStoreSession(): StoreSessionInfo {
  return React.useContext(StoreSessionContext);
}
