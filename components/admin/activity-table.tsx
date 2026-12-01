"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import { formatDateTime } from "@/shared/format";

export interface ActivityRow {
  id: number;
  userName: string;
  action: string;
  entityType: string | null;
  meta: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: number;
}

const actionLabels: Record<string, string> = {
  "auth.sign_in": "Signed in",
  "user.create": "Added a team member",
  "user.role_change": "Changed a role",
  "user.disable": "Disabled a team member",
  "user.enable": "Enabled a team member",
};

function details(row: ActivityRow): string {
  const m = row.meta ?? {};
  if (row.action === "user.create") return `${m.email} as ${m.role}`;
  if (row.action === "user.role_change") return `${m.from} → ${m.to}`;
  return "";
}

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, ActivityRow>();
const columns = helper.columns([
  helper.accessor("createdAt", { header: "When", cell: (info) => <span className="whitespace-nowrap text-muted">{formatDateTime(info.getValue())}</span> }),
  helper.accessor("userName", { header: "Who", cell: (info) => <span className="font-medium text-ink">{info.getValue()}</span> }),
  helper.accessor("action", { header: "What", cell: (info) => actionLabels[info.getValue()] ?? info.getValue() }),
  helper.display({ id: "details", header: "Details", cell: (info) => <span className="text-muted">{details(info.row.original)}</span> }),
]);

export function ActivityTable({ rows }: { rows: ActivityRow[] }) {
  const table = useTable({ features, columns, data: rows, getRowId: (row) => String(row.id) });
  if (rows.length === 0) {
    return <p className="rounded-2xl border border-line bg-white p-6 text-muted">No activity yet. Sign-ins and team changes will show up here.</p>;
  }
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
                  <td key={cell.id} className="px-4 py-3">
                    <table.FlexRender cell={cell} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col divide-y divide-line rounded-2xl border border-line bg-white md:hidden" aria-label="Activity">
        {table.getRowModel().rows.map((row) => {
          const r = row.original;
          return (
            <li key={row.id} className="p-4">
              <p className="text-ink">
                <span className="font-medium">{r.userName}</span> {(actionLabels[r.action] ?? r.action).toLowerCase()}
              </p>
              {details(r) ? <p className="text-sm text-muted">{details(r)}</p> : null}
              <p className="mt-1 text-sm text-muted">{formatDateTime(r.createdAt)}</p>
            </li>
          );
        })}
      </ul>
    </>
  );
}
