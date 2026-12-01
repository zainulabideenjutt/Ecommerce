"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/ui/toaster";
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
  return { busyId, run };
}

function RoleControl({ member, isSelf, onChange, busy }: { member: StaffUserRow; isSelf: boolean; busy: boolean; onChange: (role: "admin" | "staff") => void }) {
  if (isSelf) return <span className="text-ink">{member.role === "admin" ? "Admin" : "Staff"} (you)</span>;
  return (
    <div className="w-36">
      <Select
        label={`Role for ${member.name}`}
        options={roleOptions}
        value={member.role}
        disabled={busy}
        onValueChange={(v) => v && v !== member.role && onChange(v as "admin" | "staff")}
        className="[&>[data-slot=select-label]]:sr-only"
      />
    </div>
  );
}

function StatusBadge({ disabled }: { disabled: boolean }) {
  return disabled ? <Badge tone="sale">Disabled</Badge> : <Badge>Active</Badge>;
}

export function TeamTable({ members, currentUserId }: { members: StaffUserRow[]; currentUserId: string }) {
  const { busyId, run } = useMemberActions();

  const toggle = (m: StaffUserRow) =>
    run(m, { disabled: !m.disabled }, m.disabled ? `${m.name} can sign in again` : `${m.name} can no longer sign in`);
  const setRole = (m: StaffUserRow, role: "admin" | "staff") =>
    run(m, { role }, `${m.name} is now ${role === "admin" ? "an admin" : "staff"}`);

  const columns = helper.columns([
    helper.accessor("name", {
      header: "Name",
      cell: (info) => (
        <div>
          <p className="font-medium text-ink">{info.row.original.name}</p>
          <p className="text-sm text-muted">{info.row.original.email}</p>
        </div>
      ),
    }),
    helper.accessor("role", {
      header: "Role",
      cell: (info) => (
        <RoleControl
          member={info.row.original}
          isSelf={info.row.original.id === currentUserId}
          busy={busyId === info.row.original.id}
          onChange={(role) => setRole(info.row.original, role)}
        />
      ),
    }),
    helper.accessor("disabled", { header: "Status", cell: (info) => <StatusBadge disabled={info.getValue()} /> }),
    helper.accessor("createdAt", { header: "Added", cell: (info) => <span className="text-muted">{formatDate(info.getValue())}</span> }),
    helper.display({
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: (info) =>
        info.row.original.id === currentUserId ? null : (
          <Button variant="secondary" disabled={busyId === info.row.original.id} onClick={() => toggle(info.row.original)}>
            {info.row.original.disabled ? "Enable" : "Disable"}
          </Button>
        ),
    }),
  ]);

  const table = useTable({ features, columns, data: members, getRowId: (row) => row.id });

  return (
    <>
      <div className="hidden overflow-hidden rounded-2xl border border-line bg-white md:block">
        <table className="w-full text-left text-[0.9375rem]">
          <thead className="border-b border-line bg-surface text-sm text-muted">
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => (
                  <th key={header.id} scope="col" className="px-4 py-3 font-medium">
                    {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row) => (
              <tr key={row.id} className="border-b border-line last:border-0">
                {row.getAllCells().map((cell) => (
                  <td key={cell.id} className="px-4 py-3 align-middle">
                    <table.FlexRender cell={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="flex flex-col gap-3 md:hidden" aria-label="Team members">
        {table.getRowModel().rows.map((row) => {
          const m = row.original;
          const isSelf = m.id === currentUserId;
          return (
            <li key={row.id} className="rounded-2xl border border-line bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-medium text-ink">{m.name}</p>
                  <p className="truncate text-sm text-muted">{m.email}</p>
                </div>
                <StatusBadge disabled={m.disabled} />
              </div>
              <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
                <RoleControl member={m} isSelf={isSelf} busy={busyId === m.id} onChange={(role) => setRole(m, role)} />
                {isSelf ? null : (
                  <Button variant="secondary" disabled={busyId === m.id} onClick={() => toggle(m)}>
                    {m.disabled ? "Enable" : "Disable"}
                  </Button>
                )}
              </div>
              <p className="mt-3 text-sm text-muted">Added {formatDate(m.createdAt)}</p>
            </li>
          );
        })}
      </ul>
    </>
  );
}
