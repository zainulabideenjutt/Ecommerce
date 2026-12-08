"use client";

import { useForm } from "@tanstack/react-form";
import CircleCheck from "lucide-react/icons/circle-check";
import Lock from "lucide-react/icons/lock";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { ApiError, adminFetch } from "@/client/admin-api";
import { FormField } from "@/components/admin/form-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { formatDateTime } from "@/shared/format";
import { PERMISSION_GROUPS } from "@/shared/permissions";
import { changeOwnEmailSchema, updateOwnNameSchema, type StaffProfileDTO } from "@/shared/staff-profile";

// FR-A8.4. Stitch screens "Admin My Profile" (desktop) and "Mobile Admin My Profile (Staff)".
// Admins change their name, sign-in email and password here; staff only their password.

type Fields = Record<string, string[]>;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase();
}

function issues(client: unknown[], server: string[] | undefined) {
  return [...(client as Array<string | { message?: string }>), ...(server ?? [])];
}

function SubmitButton({ busy, children, busyLabel }: { busy: boolean; children: ReactNode; busyLabel: string }) {
  return (
    <div className="flex justify-end">
      <Button type="submit" disabled={busy} className="w-full sm:w-auto">
        {busy ? <Spinner /> : null}
        {busy ? busyLabel : children}
      </Button>
    </div>
  );
}

function FormError({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  ) : null;
}

/** Splits an API failure into field messages (shown under inputs) or one form message. */
function readError(err: unknown, setFields: (f: Fields) => void, setMessage: (m: string | null) => void) {
  if (err instanceof ApiError && Object.keys(err.fields).length > 0) {
    setFields(err.fields);
    setMessage(null);
  } else {
    setFields({});
    setMessage(err instanceof Error ? err.message : "That didn't work. Try again.");
  }
}

export function ProfileHeader({ profile }: { profile: StaffProfileDTO }) {
  const isAdmin = profile.role === "admin";
  return (
    <section className="flex items-center gap-4 sm:items-start sm:gap-5">
      <span
        aria-hidden
        className="flex size-14 shrink-0 items-center justify-center rounded-full border bg-surface-high text-base font-semibold sm:size-16 sm:text-xl"
      >
        {initials(profile.name)}
      </span>
      <div className="min-w-0 space-y-1.5">
        <h1 className="truncate text-lg font-semibold tracking-tight sm:text-2xl">{profile.name}</h1>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="truncate text-muted-foreground">{profile.email}</span>
          {isAdmin ? <Badge>Admin</Badge> : <Badge variant="outline">Staff</Badge>}
          {isAdmin ? <span className="text-muted-foreground">Full access</span> : null}
        </div>
        <p className="hidden text-sm text-muted-foreground sm:block">Your own sign-in details for the admin panel.</p>
      </div>
    </section>
  );
}

export function NameCard({ name }: { name: string }) {
  const router = useRouter();
  const [fields, setFields] = useState<Fields>({});
  const [message, setMessage] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { name },
    validators: { onSubmit: updateOwnNameSchema },
    onSubmit: async ({ value }) => {
      setFields({});
      setMessage(null);
      try {
        await adminFetch("/profile", { method: "PATCH", json: { name: value.name.trim() } });
        toast.success("Name updated");
        router.refresh();
      } catch (err) {
        readError(err, setFields, setMessage);
      }
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Profile</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          aria-label="Profile"
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
          className="flex flex-col gap-5"
        >
          <form.Field name="name">
            {(field) => (
              <FormField id="profile-name" label="Full name" errors={issues(field.state.meta.errors, fields.name)}>
                <Input
                  id="profile-name"
                  autoComplete="name"
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </FormField>
            )}
          </form.Field>
          <FormError message={message} />
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(busy) => (
              <SubmitButton busy={busy} busyLabel="Saving…">
                Save name
              </SubmitButton>
            )}
          </form.Subscribe>
        </form>
      </CardContent>
    </Card>
  );
}

export function EmailCard({ email }: { email: string }) {
  const router = useRouter();
  const [fields, setFields] = useState<Fields>({});
  const [message, setMessage] = useState<string | null>(null);
  const form = useForm({
    defaultValues: { email: "", currentPassword: "" },
    validators: { onSubmit: changeOwnEmailSchema },
    onSubmit: async ({ value, formApi }) => {
      setFields({});
      setMessage(null);
      try {
        const next = await adminFetch<StaffProfileDTO>("/profile/email", { json: value });
        toast.success("Email changed", { description: `Sign in with ${next.email} from now on.` });
        formApi.reset();
        router.refresh();
      } catch (err) {
        readError(err, setFields, setMessage);
      }
    },
  });

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-baseline justify-between gap-2">
        <CardTitle>
          <h2>Sign-in email</h2>
        </CardTitle>
        <span className="min-w-0 truncate text-sm text-muted-foreground">
          Current: <strong className="font-medium text-foreground">{email}</strong>
        </span>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          aria-label="Sign-in email"
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
          className="flex flex-col gap-4"
        >
          <form.Field name="email">
            {(field) => (
              <FormField id="profile-new-email" label="New email" errors={issues(field.state.meta.errors, fields.email)}>
                <Input
                  id="profile-new-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="you@zainwear.pk"
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </FormField>
            )}
          </form.Field>
          <form.Field name="currentPassword">
            {(field) => (
              <FormField
                id="profile-email-password"
                label="Current password"
                errors={issues(field.state.meta.errors, fields.currentPassword)}
              >
                <Input
                  id="profile-email-password"
                  type="password"
                  autoComplete="current-password"
                  value={field.state.value}
                  onBlur={field.handleBlur}
                  onChange={(e) => field.handleChange(e.target.value)}
                />
              </FormField>
            )}
          </form.Field>
          <p className="text-xs leading-relaxed text-muted-foreground">
            We&apos;ll send a notice to your old email. You&apos;ll stay signed in here; other devices are signed out.
          </p>
          <FormError message={message} />
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(busy) => (
              <SubmitButton busy={busy} busyLabel="Changing…">
                Change email
              </SubmitButton>
            )}
          </form.Subscribe>
        </form>
      </CardContent>
    </Card>
  );
}

const passwordFormSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password").max(128),
    newPassword: z.string().min(10, "Use at least 10 characters").max(128),
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: "Passwords don't match" });

export function PasswordCard() {
  const [fields, setFields] = useState<Fields>({});
  const [message, setMessage] = useState<string | null>(null);
  const [signOutOthers, setSignOutOthers] = useState(true);
  const form = useForm({
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
    validators: { onSubmit: passwordFormSchema },
    onSubmit: async ({ value, formApi }) => {
      setFields({});
      setMessage(null);
      try {
        await adminFetch("/profile/password", {
          json: { currentPassword: value.currentPassword, newPassword: value.newPassword, revokeOtherSessions: signOutOthers },
        });
        toast.success("Password changed", {
          description: signOutOthers ? "Other devices have been signed out." : undefined,
        });
        formApi.reset();
      } catch (err) {
        readError(err, setFields, setMessage);
      }
    },
  });

  const passwordInput = (
    name: "currentPassword" | "newPassword" | "confirmPassword",
    id: string,
    label: string,
    autoComplete: string,
    hint?: string,
  ) => (
    <form.Field name={name}>
      {(field) => (
        <FormField id={id} label={label} hint={hint} errors={issues(field.state.meta.errors, fields[name])}>
          <Input
            id={id}
            type="password"
            autoComplete={autoComplete}
            value={field.state.value}
            onBlur={field.handleBlur}
            onChange={(e) => field.handleChange(e.target.value)}
          />
        </FormField>
      )}
    </form.Field>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Password</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          aria-label="Password"
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
          className="flex flex-col gap-4"
        >
          {passwordInput("currentPassword", "profile-current-password", "Current password", "current-password")}
          {passwordInput("newPassword", "profile-new-password", "New password", "new-password", "At least 10 characters")}
          {passwordInput("confirmPassword", "profile-confirm-password", "Confirm new password", "new-password")}
          <div className="flex min-h-11 items-center gap-2.5 lg:min-h-0">
            <Checkbox
              id="profile-sign-out-others"
              checked={signOutOthers}
              onCheckedChange={(v) => setSignOutOthers(v === true)}
            />
            <Label htmlFor="profile-sign-out-others" className="font-normal">
              Sign out of other devices
            </Label>
          </div>
          <FormError message={message} />
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(busy) => (
              <SubmitButton busy={busy} busyLabel="Changing…">
                Change password
              </SubmitButton>
            )}
          </form.Subscribe>
        </form>
      </CardContent>
    </Card>
  );
}

/** Staff: name and email are shown but only an admin can change them. */
export function ReadOnlyProfileCard({ profile }: { profile: StaffProfileDTO }) {
  const rows = [
    { label: "Full name", value: profile.name },
    { label: "Sign-in email", value: profile.email },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Profile</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <dl className="flex flex-col divide-y">
          {rows.map((row) => (
            <div key={row.label} className="flex items-center justify-between gap-3 py-3 first:pt-0">
              <div className="flex min-w-0 flex-col gap-0.5">
                <dt className="text-xs text-muted-foreground">{row.label}</dt>
                <dd className="truncate text-sm font-medium">{row.value}</dd>
              </div>
              <Lock aria-label="Can't be changed here" className="size-4 shrink-0 text-muted-foreground" />
            </div>
          ))}
        </dl>
        <p className="border-t pt-3 text-xs leading-relaxed text-muted-foreground">
          Your name and email are managed by your store admin. Ask them if something needs to change.
        </p>
      </CardContent>
    </Card>
  );
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

/** Staff: what they can do, grouped by area. */
export function AccessCard({ profile }: { profile: StaffProfileDTO }) {
  const granted = new Set<string>(profile.permissions);
  const lines = PERMISSION_GROUPS.flatMap((group) => {
    const items = group.items.filter((i) => granted.has(i.key));
    return items.length > 0 ? [`${group.label} — ${items.map((i) => lowerFirst(i.label)).join(", ")}`] : [];
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Your access</h2>
        </CardTitle>
        <CardDescription>What you can do in the admin panel</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {lines.length > 0 ? (
          <ul className="flex flex-col gap-2.5" aria-label="Your access">
            {lines.map((line) => (
              <li key={line} className="flex items-start gap-2.5 text-sm">
                <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-brand" />
                <span className="leading-snug">{line}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">You don&apos;t have access to any area yet.</p>
        )}
        <p className="border-t pt-3 text-xs text-muted-foreground">Need more access? Ask your admin.</p>
      </CardContent>
    </Card>
  );
}

/** Admin: when they last signed in before this session, and a link to the full log. */
export function SecurityCard({ profile }: { profile: StaffProfileDTO }) {
  const last = profile.previousSignInAt
    ? `${formatDateTime(profile.previousSignInAt)}${profile.previousSignInIp ? ` · ${profile.previousSignInIp}` : ""}`
    : "This is your first sign-in";
  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-surface px-6 py-4">
      <div className="space-y-0.5">
        <h2 className="text-sm font-semibold">Security</h2>
        <p className="text-sm text-muted-foreground">Previous sign-in: {last}</p>
      </div>
      <Link href="/admin/activity" className="inline-flex min-h-11 items-center text-sm font-medium text-brand hover:underline lg:min-h-0">
        View activity log →
      </Link>
    </section>
  );
}
