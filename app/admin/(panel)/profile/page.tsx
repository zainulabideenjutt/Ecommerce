import type { Metadata } from "next";
import {
  AccessCard,
  EmailCard,
  NameCard,
  PasswordCard,
  ProfileHeader,
  ReadOnlyProfileCard,
  SecurityCard,
} from "@/components/admin/my-profile";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { getStaffProfile } from "@/server/services/staff-profile";

export const metadata: Metadata = { title: "My profile" };

// FR-A8.4. Every team member can open this page, whatever their permissions.
export default async function MyProfilePage() {
  const staff = await requireStaffPage();
  const profile = getStaffProfile(getDb(), staff);
  const isAdmin = profile.role === "admin";

  return (
    <div className="mx-auto flex w-full max-w-[880px] flex-col gap-5 sm:gap-8">
      <ProfileHeader profile={profile} />
      {isAdmin ? (
        <>
          <NameCard name={profile.name} />
          <EmailCard email={profile.email} />
          <PasswordCard />
          <SecurityCard profile={profile} />
        </>
      ) : (
        <>
          <ReadOnlyProfileCard profile={profile} />
          <AccessCard profile={profile} />
          <PasswordCard />
        </>
      )}
    </div>
  );
}
