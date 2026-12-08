"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import ChevronRight from "lucide-react/icons/chevron-right";
import Link from "next/link";
import { DataTable } from "@/components/admin/data-table";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatDate } from "@/shared/format";
import { isDefaultPermissionSet, permissionSections } from "@/shared/permissions";
import type { StaffUserRow } from "@/shared/team";

// FR-A8.1, FR-A8.3. Stitch screen "Admin Team": who can sign in, their role, access and status.
// Role, access, disabling and deleting are changed on the member's own page.
const features = tableFeatures({});
const helper = createColumnHelper<typeof features, StaffUserRow>();

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase();
}

function Avatar({ member, isSelf, size = "md" }: { member: StaffUserRow; isSelf: boolean; size?: "md" | "lg" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full text-xs font-semibold",
        size === "lg" ? "size-10" : "size-9",
        isSelf ? "bg-brand-container text-brand-container-foreground" : member.disabled ? "bg-surface-mid text-muted-foreground" : "bg-surface-high text-foreground",
      )}
    >
      {initials(member.name)}
    </span>
  );
}

function MemberCell({ member, isSelf }: { member: StaffUserRow; isSelf: boolean }) {
  return (
    <Link href={isSelf ? "/admin/profile" : `/admin/users/${member.id}`} className="group flex min-w-0 items-center gap-3.5">
      <Avatar member={member} isSelf={isSelf} />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-medium text-foreground underline-offset-4 group-hover:underline">{member.name}</span>
          {isSelf ? <span className="text-xs text-muted-foreground">(you)</span> : null}
        </span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">{member.email}</span>
      </span>
    </Link>
  );
}

function RoleBadge({ role }: { role: StaffUserRow["role"] }) {
  return role === "admin" ? <Badge>Admin</Badge> : <Badge variant="outline">Staff</Badge>;
}

function AccessCell({ member }: { member: StaffUserRow }) {
  if (member.role === "admin") return <span className="text-sm">Full access</span>;
  if (member.permissions.length === 0) return <Badge variant="warning">No access</Badge>;
  if (isDefaultPermissionSet(member.permissions)) return <Badge variant="secondary">Default access</Badge>;
  const sections = permissionSections(member.permissions);
  const shown = sections.slice(0, 3);
  return (
    <span className="flex flex-wrap items-center gap-1.5" data-testid="access-custom">
      <Badge variant="secondary">
        Custom · {member.permissions.length} {member.permissions.length === 1 ? "permission" : "permissions"}
      </Badge>
      {shown.map((s) => (
        <span key={s} className="rounded border bg-surface px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          {s}
        </span>
      ))}
      {sections.length > shown.length ? (
        <span className="rounded bg-surface-mid px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">+{sections.length - shown.length}</span>
      ) : null}
    </span>
  );
}

function StatusBadge({ disabled }: { disabled: boolean }) {
  return disabled ? (
    <Badge variant="secondary">
      <span aria-hidden className="size-1.5 rounded-full bg-muted-foreground" />
      Disabled
    </Badge>
  ) : (
    <Badge variant="success">
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      Active
    </Badge>
  );
}

function EditLink({ member, isSelf }: { member: StaffUserRow; isSelf: boolean }) {
  return (
    <Link
      href={isSelf ? "/admin/profile" : `/admin/users/${member.id}`}
      aria-label={`Edit ${member.name}`}
      className="inline-flex min-h-11 items-center gap-0.5 text-sm font-medium text-brand hover:underline lg:min-h-0"
    >
      Edit
      <ChevronRight aria-hidden className="size-4" />
    </Link>
  );
}

export function TeamTable({ members, currentUserId }: { members: StaffUserRow[]; currentUserId: string }) {
  const columns = helper.columns([
    helper.accessor("name", {
      header: "Member",
      cell: (info) => <MemberCell member={info.row.original} isSelf={info.row.original.id === currentUserId} />,
    }),
    helper.accessor("role", { header: "Role", cell: (info) => <RoleBadge role={info.getValue()} /> }),
    helper.display({ id: "access", header: "Access", cell: (info) => <AccessCell member={info.row.original} /> }),
    helper.accessor("disabled", { header: "Status", cell: (info) => <StatusBadge disabled={info.getValue()} /> }),
    helper.accessor("createdAt", {
      header: "Added",
      cell: (info) => <span className="text-muted-foreground tabular-nums">{formatDate(info.getValue())}</span>,
    }),
    helper.display({
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: (info) => (
        <div className="flex justify-end">
          <EditLink member={info.row.original} isSelf={info.row.original.id === currentUserId} />
        </div>
      ),
    }),
  ]);

  const table = useTable({ features, columns, data: members, getRowId: (row) => row.id });

  return (
    <>
      <DataTable table={table} label="Team members" className="hidden lg:block" />

      <ul className="flex flex-col gap-3 lg:hidden" aria-label="Team members">
        {members.map((m) => {
          const isSelf = m.id === currentUserId;
          return (
            <li key={m.id} className="flex flex-col gap-3.5 rounded-xl bg-card p-4 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <MemberCell member={m} isSelf={isSelf} />
                <StatusBadge disabled={m.disabled} />
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
                <RoleBadge role={m.role} />
                <AccessCell member={m} />
              </div>
              <div className="flex items-center justify-between border-t pt-2 text-xs">
                <span className="text-muted-foreground tabular-nums">Added {formatDate(m.createdAt)}</span>
                <EditLink member={m} isSelf={isSelf} />
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
