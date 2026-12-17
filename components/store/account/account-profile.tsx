"use client";

import { useQuery } from "@tanstack/react-query";
import type { CustomerProfileDTO } from "@/shared/account";
import { accountApi, accountKeys } from "./account-api";
import { ProfileSecurityForms } from "./profile-security-forms";

// "Profile & password" section of the account portal: its own page, so the sidebar
// highlight comes from the URL like every other section.
export function AccountProfileView({
  initialProfile,
  whatsappOtpEnabled = false,
}: {
  initialProfile: CustomerProfileDTO;
  whatsappOtpEnabled?: boolean;
}) {
  const profileQuery = useQuery({
    queryKey: accountKeys.profile,
    queryFn: ({ signal }) => accountApi.getProfile(signal),
    initialData: initialProfile,
  });
  return <ProfileSecurityForms profile={profileQuery.data} whatsappOtpEnabled={whatsappOtpEnabled} />;
}
