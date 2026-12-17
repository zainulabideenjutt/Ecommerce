"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import CircleAlert from "lucide-react/icons/circle-alert";
import ShieldCheck from "lucide-react/icons/shield-check";
import { toast } from "sonner";
import { authClient } from "@/client/auth-client";
import { StoreApiError } from "@/client/orders-api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { t } from "@/i18n";
import { changePasswordSchema, updateProfileSchema, type CustomerProfileDTO } from "@/shared/account";
import { accountApi, accountKeys } from "./account-api";
import { toPkLocalDisplay } from "./auth-helpers";
import { PasswordInput } from "./password-input";
import { PkPhoneInput } from "./pk-phone-input";

export function ProfileSecurityForms({
  profile,
  whatsappOtpEnabled = false,
}: {
  profile: CustomerProfileDTO;
  whatsappOtpEnabled?: boolean;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  // Personal details state
  const [name, setName] = React.useState(profile.name);
  const [phoneInput, setPhoneInput] = React.useState(toPkLocalDisplay(profile.phoneNumber));
  const [profileError, setProfileError] = React.useState<string | null>(null);
  const [profileFields, setProfileFields] = React.useState<Record<string, string>>({});
  const [profilePending, setProfilePending] = React.useState(false);

  React.useEffect(() => {
    setName(profile.name);
    setPhoneInput(toPkLocalDisplay(profile.phoneNumber));
  }, [profile.name, profile.phoneNumber]);

  // Password form state
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [passwordError, setPasswordError] = React.useState<string | null>(null);
  const [passwordFields, setPasswordFields] = React.useState<Record<string, string>>({});
  const [passwordPending, setPasswordPending] = React.useState(false);

  const handleProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    setProfileFields({});

    const parsed = updateProfileSchema.safeParse({
      name: name.trim(),
      phoneNumber: phoneInput.trim() === "" ? "" : phoneInput.trim(),
    });
    if (!parsed.success) {
      const nextFields: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "_");
        nextFields[key] ??= issue.message;
      }
      setProfileFields(nextFields);
      return;
    }

    setProfilePending(true);
    try {
      const updated = await accountApi.updateProfile({
        name: parsed.data.name,
        phoneNumber: parsed.data.phoneNumber === "" ? null : parsed.data.phoneNumber,
      });
      queryClient.setQueryData(accountKeys.profile, updated);
      await authClient.getSession({ fetchOptions: { cache: "no-store" } });
      toast.success(t("account.profile.saved"));
      router.refresh();
    } catch (error) {
      if (error instanceof StoreApiError) {
        setProfileError(error.message);
        if (Object.keys(error.fields).length > 0) {
          setProfileFields(error.fields);
        }
      } else {
        setProfileError(t("orders.ui.error.generic"));
      }
    } finally {
      setProfilePending(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordFields({});

    const parsed = changePasswordSchema.safeParse({ currentPassword, newPassword });
    const nextFields: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "_");
        nextFields[key] ??= issue.message;
      }
    }
    if (newPassword !== confirmPassword) {
      nextFields.confirmPassword = "Passwords do not match.";
    }
    if (Object.keys(nextFields).length > 0 || !parsed.success) {
      setPasswordFields(nextFields);
      return;
    }

    setPasswordPending(true);
    try {
      await accountApi.changePassword(parsed.data);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.success(t("account.password.saved"));
    } catch (error) {
      if (error instanceof StoreApiError) {
        setPasswordError(error.message);
        if (Object.keys(error.fields).length > 0) {
          setPasswordFields(error.fields);
        }
      } else {
        setPasswordError(t("orders.ui.error.generic"));
      }
    } finally {
      setPasswordPending(false);
    }
  };

  return (
    <section aria-labelledby="profile-section-heading" className="flex flex-col gap-4">
      <h1 id="profile-section-heading" className="font-heading text-2xl font-semibold tracking-tight sm:text-3xl">
        {t("account.profile.title")}
      </h1>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("account.profile.detailsCard")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleProfileSubmit} noValidate className="flex flex-col gap-5">
              {profileError ? (
                <Alert variant="destructive">
                  <CircleAlert aria-hidden />
                  <AlertDescription>{profileError}</AlertDescription>
                </Alert>
              ) : null}

              <FieldGroup>
                <Field data-invalid={Boolean(profileFields.name) || undefined}>
                  <FieldLabel htmlFor="profile-name">{t("auth.field.name")}</FieldLabel>
                  <Input
                    id="profile-name"
                    name="name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={profilePending}
                    aria-invalid={Boolean(profileFields.name) || undefined}
                  />
                  {profileFields.name ? <FieldError>{profileFields.name}</FieldError> : null}
                </Field>

                <Field data-invalid={Boolean(profileFields.phoneNumber) || undefined}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <FieldLabel htmlFor="profile-phone">{t("auth.field.phone")}</FieldLabel>
                    {profile.phoneNumber ? (
                      profile.phoneNumberVerified ? (
                        <Badge variant="brand">
                          <ShieldCheck aria-hidden />
                          {t("account.phoneVerified")}
                        </Badge>
                      ) : whatsappOtpEnabled ? (
                        <div className="flex items-center gap-2">
                          <Badge variant="warning">{t("account.phoneUnverified")}</Badge>
                          <Link
                            href="/account/verify-phone"
                            className="inline-flex min-h-11 items-center text-xs font-medium text-brand hover:underline lg:min-h-0"
                          >
                            {t("account.verifyNow")}
                          </Link>
                        </div>
                      ) : null
                    ) : null}
                  </div>
                  <PkPhoneInput
                    id="profile-phone"
                    name="phoneNumber"
                    value={phoneInput}
                    onChange={setPhoneInput}
                    disabled={profilePending}
                    invalid={Boolean(profileFields.phoneNumber)}
                    describedBy={profileFields.phoneNumber ? "profile-phone-err" : "profile-phone-hint"}
                  />
                  <FieldDescription id="profile-phone-hint">{t("auth.field.phoneHint")}</FieldDescription>
                  {profileFields.phoneNumber ? (
                    <FieldError id="profile-phone-err">{profileFields.phoneNumber}</FieldError>
                  ) : null}
                </Field>

                <Field>
                  <FieldLabel htmlFor="profile-email">{t("auth.field.email")}</FieldLabel>
                  <Input
                    id="profile-email"
                    type="email"
                    value={profile.email}
                    placeholder={t("account.profile.noEmail")}
                    disabled
                    readOnly
                  />
                </Field>
              </FieldGroup>

              <Button type="submit" className="w-full sm:w-fit" disabled={profilePending}>
                {profilePending ? <Spinner /> : null}
                {t("account.profile.save")}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("account.password.card")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form method="post" onSubmit={handlePasswordSubmit} noValidate className="flex flex-col gap-5">
              {passwordError ? (
                <Alert variant="destructive">
                  <CircleAlert aria-hidden />
                  <AlertDescription>{passwordError}</AlertDescription>
                </Alert>
              ) : null}

              <FieldGroup>
                <Field data-invalid={Boolean(passwordFields.currentPassword) || undefined}>
                  <FieldLabel htmlFor="password-current">{t("account.password.current")}</FieldLabel>
                  <PasswordInput
                    id="password-current"
                    name="currentPassword"
                    autoComplete="current-password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    disabled={passwordPending}
                    invalid={Boolean(passwordFields.currentPassword)}
                  />
                  {passwordFields.currentPassword ? (
                    <FieldError>{passwordFields.currentPassword}</FieldError>
                  ) : null}
                </Field>

                <Field data-invalid={Boolean(passwordFields.newPassword) || undefined}>
                  <FieldLabel htmlFor="password-new">{t("account.password.new")}</FieldLabel>
                  <PasswordInput
                    id="password-new"
                    name="newPassword"
                    autoComplete="new-password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    disabled={passwordPending}
                    invalid={Boolean(passwordFields.newPassword)}
                  />
                  {passwordFields.newPassword ? (
                    <FieldError>{passwordFields.newPassword}</FieldError>
                  ) : null}
                </Field>

                <Field data-invalid={Boolean(passwordFields.confirmPassword) || undefined}>
                  <FieldLabel htmlFor="password-confirm">{t("account.password.confirm")}</FieldLabel>
                  <PasswordInput
                    id="password-confirm"
                    name="confirmPassword"
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={passwordPending}
                    invalid={Boolean(passwordFields.confirmPassword)}
                  />
                  {passwordFields.confirmPassword ? (
                    <FieldError>{passwordFields.confirmPassword}</FieldError>
                  ) : null}
                </Field>
              </FieldGroup>

              <Button type="submit" className="w-full sm:w-fit" disabled={passwordPending}>
                {passwordPending ? <Spinner /> : null}
                {t("account.password.submit")}
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </section>
  );
}
