"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import Pencil from "lucide-react/icons/pencil";
import Trash2 from "lucide-react/icons/trash-2";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { DataTable } from "@/components/admin/data-table";
import { OptionSelect } from "@/components/admin/fields";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/shared/format";
import type { StaffUserRow } from "@/shared/team";

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, StaffUserRow>();
const roleOptions = [
  { value: "staff", label: "Staff" },
  { value: "admin", label: "Admin" },
];

async function updateMember(id: string, body: { role?: "admin" | "staff"; disabled?: boolean }) {
  const res = await fetch(`/api/admin/users/${id}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(data?.error?.message ?? "Couldn't save the change. Try again.");
  }
}

async function deleteMember(id: string) {
  const res = await fetch(`/api/admin/users/${id}`, { method: "DELETE" });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(data?.error?.message ?? "Couldn't delete this team member. Try again.");
  }
}

function useMemberActions() {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  async function run(member: StaffUserRow, body: Parameters<typeof updateMember>[1], done: string) {
    setBusyId(member.id);
    try {
      await updateMember(member.id, body);
      toast.success(done);
      router.refresh();
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusyId(null);
    }
  }
  return { busyId, run, router };
}

// `place` keeps ids unique: the table (desktop) and the cards (phones) are both in the page.
function RoleControl({ member, isSelf, onChange, busy, place }: { member: StaffUserRow; isSelf: boolean; busy: boolean; onChange: (role: "admin" | "staff") => void; place: "table" | "card" }) {
  if (isSelf) return <span className="text-sm">{member.role === "admin" ? "Admin" : "Staff"} (you)</span>;
  return (
    <OptionSelect
      id={`role-${place}-${member.id}`}
      label={`Role for ${member.name}`}
      hideLabel
      options={roleOptions}
      value={member.role}
      disabled={busy}
      onValueChange={(v) => v !== member.role && onChange(v as "admin" | "staff")}
      className="w-36"
    />
  );
}

function StatusBadge({ disabled }: { disabled: boolean }) {
  return disabled ? <Badge variant="destructive">Disabled</Badge> : <Badge variant="success">Active</Badge>;
}

export function TeamTable({ members, currentUserId }: { members: StaffUserRow[]; currentUserId: string }) {
  const { busyId, run, router } = useMemberActions();

  const toggle = (m: StaffUserRow) =>
    run(m, { disabled: !m.disabled }, m.disabled ? `${m.name} can sign in again` : `${m.name} can no longer sign in`);
  const setRole = (m: StaffUserRow, role: "admin" | "staff") =>
    run(m, { role }, `${m.name} is now ${role === "admin" ? "an admin" : "staff"}`);

  const columns = helper.columns([
    helper.accessor("name", {
      header: "Name",
      cell: (info) => {
        const m = info.row.original;
        return (
          <Link href={`/admin/users/${m.id}`} className="group block">
            <p className="font-medium text-foreground underline-offset-4 group-hover:underline">{m.name}</p>
            <p className="text-sm text-muted-foreground">{m.email}</p>
          </Link>
        );
      },
    }),
    helper.accessor("role", {
      header: "Role",
      cell: (info) => (
        <RoleControl
          member={info.row.original}
          isSelf={info.row.original.id === currentUserId}
          busy={busyId === info.row.original.id}
          onChange={(role) => setRole(info.row.original, role)}
          place="table"
        />
      ),
    }),
    helper.accessor("disabled", { header: "Status", cell: (info) => <StatusBadge disabled={info.getValue()} /> }),
    helper.accessor("createdAt", { header: "Added", cell: (info) => <span className="text-muted-foreground">{formatDate(info.getValue())}</span> }),
    helper.display({
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: (info) => {
        const m = info.row.original;
        const isSelf = m.id === currentUserId;
        return (
          <div className="flex items-center justify-end gap-1">
            <Button variant="ghost" size="icon-sm" asChild>
              <Link href={`/admin/users/${m.id}`} aria-label={`Edit ${m.name}`}>
                <Pencil aria-hidden />
              </Link>
            </Button>
            {isSelf ? null : (
              <>
                <Button type="button" variant="outline" size="sm" disabled={busyId === m.id} onClick={() => toggle(m)}>
                  {m.disabled ? "Enable" : "Disable"}
                </Button>
                <ConfirmDialog
                  trigger={
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Delete ${m.name}`} className="text-muted-foreground hover:text-destructive">
                      <Trash2 aria-hidden />
                    </Button>
                  }
                  title={`Delete ${m.name}?`}
                  description="This removes their account and signs them out immediately. Past activity logs keep their name."
                  confirmLabel="Delete member"
                  pendingLabel="Deleting…"
                  danger
                  onConfirm={async () => {
                    await deleteMember(m.id);
                    toast.success(`${m.name} deleted`);
                    router.refresh();
                  }}
                />
              </>
            )}
          </div>
        );
      },
    }),
  ]);

  const table = useTable({ features, columns, data: members, getRowId: (row) => row.id });

  return (
    <>
      <DataTable table={table} label="Team members" className="hidden lg:block" />

      <ul className="flex flex-col gap-3 lg:hidden" aria-label="Team members">
        {table.getRowModel().rows.map((row) => {
          const m = row.original;
          const isSelf = m.id === currentUserId;
          return (
            <li key={row.id} className="rounded-xl bg-card shadow-card p-4">
              <div className="flex items-start justify-between gap-3">
                <Link href={`/admin/users/${m.id}`} className="group min-w-0 flex-1">
                  <p className="font-medium text-foreground underline-offset-4 group-hover:underline">{m.name}</p>
                  <p className="truncate text-sm text-muted-foreground">{m.email}</p>
                </Link>
                <StatusBadge disabled={m.disabled} />
              </div>
              <div className="mt-4 flex flex-wrap items-end justify-between gap-2">
                <RoleControl member={m} isSelf={isSelf} busy={busyId === m.id} onChange={(role) => setRole(m, role)} place="card" />
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="icon" asChild>
                    <Link href={`/admin/users/${m.id}`} aria-label={`Edit ${m.name}`}>
                      <Pencil aria-hidden />
                    </Link>
                  </Button>
                  {isSelf ? null : (
                    <>
                      <Button type="button" variant="outline" disabled={busyId === m.id} onClick={() => toggle(m)}>
                        {m.disabled ? "Enable" : "Disable"}
                      </Button>
                      <ConfirmDialog
                        trigger={
                          <Button type="button" variant="ghost" size="icon" aria-label={`Delete ${m.name}`} className="text-muted-foreground hover:text-destructive">
                            <Trash2 aria-hidden />
                          </Button>
                        }
                        title={`Delete ${m.name}?`}
                        description="This removes their account and signs them out immediately. Past activity logs keep their name."
                        confirmLabel="Delete member"
                        pendingLabel="Deleting…"
                        danger
                        onConfirm={async () => {
                          await deleteMember(m.id);
                          toast.success(`${m.name} deleted`);
                          router.refresh();
                        }}
                      />
                    </>
                  )}
                </div>
              </div>
              <p className="mt-3 text-sm text-muted-foreground">Added {formatDate(m.createdAt)}</p>
            </li>
          );
        })}
      </ul>
    </>
  );
}
