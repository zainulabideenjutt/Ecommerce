"use client";

import { useForm } from "@tanstack/react-form";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { OptionSelect, SwitchField } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { DEFAULT_STAFF_PERMISSIONS, type Permission } from "@/shared/permissions";
import { createStaffUserSchema, editStaffUserFormSchema, type StaffUserRow } from "@/shared/team";
import { PermissionsCard } from "./team-permissions";

const roleOptions = [
  { value: "staff", label: "Staff: limited access" },
  { value: "admin", label: "Admin: full access" },
];

type ServerErrors = Partial<Record<"name" | "email" | "password" | "role", string[]>>;

export function DeleteTeamMemberButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="text-destructive hover:text-destructive">
          <Trash2 aria-hidden />
          Delete
        </Button>
      }
      title={`Delete ${name}?`}
      description="This removes their account and signs them out immediately. Past activity logs keep their name."
      confirmLabel="Delete member"
      pendingLabel="Deleting…"
      danger
      onConfirm={async () => {
        const res = await fetch(`/api/admin/users/${id}`, { method: "DELETE" });
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
          throw new Error(data?.error?.message ?? "Couldn't delete this team member. Try again.");
        }
        toast.success(`${name} deleted`);
        router.push("/admin/users");
        router.refresh();
      }}
    />
  );
}

export function AddTeamMemberForm() {
  const router = useRouter();
  const [serverErrors, setServerErrors] = useState<ServerErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  // FR-A8.3: new staff start with the default permissions; the admin can change them here.
  const [permissions, setPermissions] = useState<Permission[]>([...DEFAULT_STAFF_PERMISSIONS]);

  const form = useForm({
    defaultValues: { name: "", email: "", password: "", role: "staff" as "staff" | "admin" },
    validators: { onSubmit: createStaffUserSchema },
    onSubmit: async ({ value }) => {
      setServerErrors({});
      setFormError(null);
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(value.role === "staff" ? { ...value, permissions } : value),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string; fields?: ServerErrors } } | null;
        setServerErrors(body?.error?.fields ?? {});
        setFormError(body?.error?.fields ? null : (body?.error?.message ?? "Couldn't add the team member. Try again."));
        return;
      }
      toast.success("Team member added", { description: `${value.name} can now sign in.` });
      router.push("/admin/users");
      router.refresh();
    },
  });

  const errorsFor = (name: keyof ServerErrors, clientErrors: unknown[]) => [
    ...(clientErrors as Array<string | { message?: string }>),
    ...(serverErrors[name] ?? []),
  ];

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
      className="flex flex-col gap-6"
    >
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Account details</h2>
          </CardTitle>
          <CardDescription>They&apos;ll sign in at /admin/login with this email and password.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="name">
                {(field) => (
                  <FormField id="tm-name" label="Full name" errors={errorsFor("name", field.state.meta.errors)}>
                    <Input id="tm-name" autoComplete="off" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="email">
                {(field) => (
                  <FormField id="tm-email" label="Email" errors={errorsFor("email", field.state.meta.errors)}>
                    <Input id="tm-email" type="email" inputMode="email" autoComplete="off" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="password">
                {(field) => (
                  <FormField
                    id="tm-password"
                    label="Temporary password"
                    hint="At least 10 characters. Share it privately."
                    errors={errorsFor("password", field.state.meta.errors)}
                  >
                    <Input id="tm-password" type="password" autoComplete="new-password" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="role">
                {(field) => (
                  <OptionSelect
                    id="tm-role"
                    label="Role"
                    options={roleOptions}
                    value={field.state.value}
                    onValueChange={(v) => field.handleChange(v as "staff" | "admin")}
                  />
                )}
              </form.Field>
            </div>
          </FieldGroup>
        </CardContent>
      </Card>

      <form.Subscribe selector={(s) => s.values.role}>
        {(role) => <PermissionsCard role={role} value={permissions} onChange={setPermissions} />}
      </form.Subscribe>

      <div className="sticky bottom-0 z-20 -mx-4 bg-card shadow-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:bottom-4 md:mx-0 md:rounded-xl">
        <div className="flex items-center justify-between gap-3">
          <p role={formError ? "alert" : undefined} className={formError ? "text-sm text-destructive" : "hidden text-sm text-muted-foreground sm:block"}>
            {formError ?? "You can change their access any time later."}
          </p>
          <div className="ms-auto flex items-center gap-2">
            <Button type="button" variant="outline" asChild>
              <Link href="/admin/users">Cancel</Link>
            </Button>
            <form.Subscribe selector={(s) => s.isSubmitting}>
              {(isSubmitting) => (
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? <Spinner /> : null}
                  {isSubmitting ? "Adding…" : "Add team member"}
                </Button>
              )}
            </form.Subscribe>
          </div>
        </div>
      </div>
    </form>
  );
}

export function EditTeamMemberForm({ member, isSelf }: { member: StaffUserRow; isSelf: boolean }) {
  const router = useRouter();
  const [serverErrors, setServerErrors] = useState<ServerErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(member.disabled);
  const [permissions, setPermissions] = useState<Permission[]>(
    member.role === "staff" ? member.permissions : [...DEFAULT_STAFF_PERMISSIONS],
  );

  const form = useForm({
    defaultValues: { name: member.name, email: member.email, password: "", role: member.role },
    validators: { onSubmit: editStaffUserFormSchema },
    onSubmit: async ({ value }) => {
      setServerErrors({});
      setFormError(null);
      const payload: {
        name?: string;
        email?: string;
        password?: string;
        role?: "admin" | "staff";
        disabled?: boolean;
        permissions?: Permission[];
      } = {};
      if (value.name.trim() !== member.name) payload.name = value.name.trim();
      if (value.email.trim().toLowerCase() !== member.email) payload.email = value.email.trim().toLowerCase();
      if (value.password.length > 0) payload.password = value.password;
      if (!isSelf && value.role !== member.role) payload.role = value.role;
      if (!isSelf && disabled !== member.disabled) payload.disabled = disabled;
      const permissionsChanged =
        member.role !== "staff" || permissions.join(",") !== member.permissions.join(",");
      if (!isSelf && value.role === "staff" && permissionsChanged) payload.permissions = permissions;

      if (Object.keys(payload).length === 0) {
        router.push("/admin/users");
        return;
      }

      const res = await fetch(`/api/admin/users/${member.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string; fields?: ServerErrors } } | null;
        setServerErrors(body?.error?.fields ?? {});
        setFormError(body?.error?.fields ? null : (body?.error?.message ?? "Couldn't save the changes. Try again."));
        return;
      }
      toast.success("Team member updated", {
        description:
          !isSelf && (payload.email || payload.password)
            ? `${value.name.trim()} will need to sign in again with the updated details.`
            : payload.permissions
              ? "Their new access applies straight away."
              : undefined,
      });
      router.push("/admin/users");
      router.refresh();
    },
  });

  const errorsFor = (name: keyof ServerErrors, clientErrors: unknown[]) => [
    ...(clientErrors as Array<string | { message?: string }>),
    ...(serverErrors[name] ?? []),
  ];

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
      className="flex flex-col gap-6"
    >
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Profile &amp; login credentials</h2>
          </CardTitle>
          <CardDescription>Update name, email, or set a new password. Leave password empty to keep the current one.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="name">
                {(field) => (
                  <FormField id="edit-name" label="Full name" errors={errorsFor("name", field.state.meta.errors)}>
                    <Input id="edit-name" autoComplete="off" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="email">
                {(field) => (
                  <FormField id="edit-email" label="Email" errors={errorsFor("email", field.state.meta.errors)}>
                    <Input id="edit-email" type="email" inputMode="email" autoComplete="off" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="password">
                {(field) => (
                  <FormField
                    id="edit-password"
                    label="New password (optional)"
                    hint="At least 10 characters if you want to reset it."
                    errors={errorsFor("password", field.state.meta.errors)}
                  >
                    <Input id="edit-password" type="password" autoComplete="new-password" placeholder="Leave empty to keep current" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
              {isSelf ? (
                <div className="flex flex-col justify-center gap-1 rounded-lg border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">Role: Admin (you)</span>
                  <span className="text-xs">You can&apos;t change your own role or disable your own account.</span>
                </div>
              ) : (
                <form.Field name="role">
                  {(field) => (
                    <OptionSelect
                      id="edit-role"
                      label="Role"
                      options={roleOptions}
                      value={field.state.value}
                      onValueChange={(v) => field.handleChange(v as "staff" | "admin")}
                    />
                  )}
                </form.Field>
              )}
            </div>
            {isSelf ? null : (
              <SwitchField
                id="edit-disabled"
                label="Disable account"
                hint="Disabled team members are signed out immediately and can't log in."
                checked={disabled}
                onCheckedChange={setDisabled}
              />
            )}
          </FieldGroup>
        </CardContent>
      </Card>

      <form.Subscribe selector={(s) => s.values.role}>
        {(role) => (
          <PermissionsCard
            role={role}
            value={permissions}
            onChange={setPermissions}
            firstName={member.name.split(" ")[0]}
            readOnlyNote={isSelf ? "You have full access as an admin. Your own access can't be changed." : undefined}
          />
        )}
      </form.Subscribe>

      <div className="sticky bottom-0 z-20 -mx-4 bg-card shadow-card px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:bottom-4 md:mx-0 md:rounded-xl">
        <div className="flex items-center justify-between gap-3">
          <p role={formError ? "alert" : undefined} className={formError ? "text-sm text-destructive" : "hidden text-sm text-muted-foreground sm:block"}>
            {formError ?? "Changes are kept only after you save."}
          </p>
          <div className="ms-auto flex items-center gap-2">
            <Button type="button" variant="outline" asChild>
              <Link href="/admin/users">Cancel</Link>
            </Button>
            <form.Subscribe selector={(s) => s.isSubmitting}>
              {(isSubmitting) => (
                <Button type="submit" disabled={isSubmitting}>
                  {isSubmitting ? <Spinner /> : null}
                  {isSubmitting ? "Saving…" : "Save changes"}
                </Button>
              )}
            </form.Subscribe>
          </div>
        </div>
      </div>
    </form>
  );
}
