"use client";

import { useForm } from "@tanstack/react-form";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormField } from "@/components/admin/form-field";
import { Button, buttonClass } from "@/components/ui/button";
import { Dialog, DialogPanel, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toaster";
import { createStaffUserSchema } from "@/shared/team";

const roleOptions = [
  { value: "staff", label: "Staff: processes orders" },
  { value: "admin", label: "Admin: full access" },
];

type ServerErrors = Partial<Record<"name" | "email" | "password" | "role", string[]>>;

export function AddTeamMember() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [serverErrors, setServerErrors] = useState<ServerErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm({
    defaultValues: { name: "", email: "", password: "", role: "staff" as "staff" | "admin" },
    validators: { onSubmit: createStaffUserSchema },
    onSubmit: async ({ value, formApi }) => {
      setServerErrors({});
      setFormError(null);
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(value),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: { message?: string; fields?: ServerErrors } } | null;
        setServerErrors(body?.error?.fields ?? {});
        setFormError(body?.error?.fields ? null : (body?.error?.message ?? "Couldn't add the team member. Try again."));
        return;
      }
      toast.success("Team member added", { description: `${value.name} can now sign in.` });
      formApi.reset();
      setOpen(false);
      router.refresh();
    },
  });

  const errorsFor = (name: keyof ServerErrors, clientErrors: unknown[]) => [
    ...(clientErrors as Array<string | { message?: string }>),
    ...(serverErrors[name] ?? []),
  ];

  return (
    <Dialog open={open} onOpenChange={(next) => setOpen(next)}>
      <DialogTrigger className={buttonClass("primary", "md")}>Add team member</DialogTrigger>
      <DialogPanel title="Add team member" description="They'll sign in at /admin/login with this email and password.">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void form.handleSubmit();
          }}
          className="flex flex-col gap-4"
        >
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
          <form.Field name="password">
            {(field) => (
              <FormField
                id="tm-password"
                label="Temporary password"
                hint="At least 10 characters. Share it privately; they should change it later."
                errors={errorsFor("password", field.state.meta.errors)}
              >
                <Input id="tm-password" type="password" autoComplete="new-password" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
              </FormField>
            )}
          </form.Field>
          <form.Field name="role">
            {(field) => (
              <div className="flex flex-col gap-1.5">
                <Select
                  label="Role"
                  options={roleOptions}
                  value={field.state.value}
                  onValueChange={(v) => v && field.handleChange(v as "staff" | "admin")}
                />
                <p className="text-sm text-muted">Staff can't see settings, reports or the team.</p>
              </div>
            )}
          </form.Field>

          {formError ? <p role="alert" className="text-sm text-sale">{formError}</p> : null}

          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(isSubmitting) => (
              <Button type="submit" size="lg" disabled={isSubmitting} className="mt-2 w-full">
                {isSubmitting ? "Adding…" : "Add team member"}
              </Button>
            )}
          </form.Subscribe>
        </form>
      </DialogPanel>
    </Dialog>
  );
}
