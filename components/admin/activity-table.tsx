"use client";

import { PERMISSION_GROUPS } from "@/shared/permissions";
import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import History from "lucide-react/icons/history";
import { DataTable } from "@/components/admin/data-table";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { formatDateTime } from "@/shared/format";

export interface ActivityRow {
  id: number;
  userName: string;
  action: string;
  entityType: string | null;
  entityId?: string | null;
  meta: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: number;
}

const actionLabels: Record<string, string> = {
  "auth.sign_in": "Signed in",
  "user.create": "Added a team member",
  "user.update": "Updated a team member",
  "user.password_reset": "Changed a team member's password",
  "user.role_change": "Changed a role",
  "user.permissions_change": "Changed access",
  "user.disable": "Disabled a team member",
  "user.enable": "Enabled a team member",
  "user.delete": "Deleted a team member",
  "profile.update": "Changed their name",
  "profile.email_change": "Changed their sign-in email",
  "profile.password_change": "Changed their password",
  "category.create": "Added a category",
  "category.update": "Edited a category",
  "category.reorder": "Reordered categories",
  "category.delete": "Deleted a category",
  "category.image_set": "Changed a category photo",
  "category.image_remove": "Removed a category photo",
  "brand.create": "Added a brand",
  "brand.update": "Edited a brand",
  "brand.delete": "Deleted a brand",
  "brand.logo_set": "Changed a brand logo",
  "brand.logo_remove": "Removed a brand logo",
  "tag.create": "Added a tag",
  "tag.update": "Edited a tag",
  "tag.delete": "Deleted a tag",
  "attribute.create": "Added an option type",
  "attribute.update": "Edited an option type",
  "attribute.delete": "Deleted an option type",
  "attribute_value.create": "Added a size or colour",
  "attribute_value.update": "Edited a size or colour",
  "attribute_value.delete": "Deleted a size or colour",
  "product.create": "Added a product",
  "product.update": "Edited a product",
  "product.duplicate": "Duplicated a product",
  "product.delete": "Deleted a product",
  "product.images_add": "Added product photos",
  "product.images_reorder": "Reordered product photos",
  "product.image_delete": "Deleted a product photo",
  "stock.adjust": "Adjusted stock",
  "inventory.threshold": "Changed the low-stock level",
  "banner.create": "Added a banner",
  "banner.update": "Edited a banner",
  "banner.delete": "Deleted a banner",
  "banner.reorder": "Reordered banners",
  "banner.image_set": "Changed a banner photo",
  "banner.image_remove": "Removed a banner photo",
  "home_sections.update": "Updated home page sections",
  "order.confirmed": "Confirmed an order",
  "order.packed": "Marked an order packed",
  "order.shipped": "Marked an order shipped",
  "order.delivered": "Marked an order delivered",
  "order.cancelled": "Cancelled an order",
  "order.returned": "Marked an order returned",
  "order.refunded": "Refunded an order",
  "order.edit": "Edited an order",
  "blacklist.add": "Blacklisted a phone number",
  "blacklist.remove": "Removed a number from the blacklist",
  "page.create": "Added a page",
  "page.update": "Edited a page",
  "page.delete": "Deleted a page",
  "faq.create": "Added an FAQ",
  "faq.update": "Edited an FAQ",
  "faq.delete": "Deleted an FAQ",
  "faq.reorder": "Reordered FAQs",
  "contact_message.read": "Marked a message read",
  "contact_message.unread": "Marked a message unread",
  "contact_message.delete": "Deleted a message",
  "review.approve": "Approved a review",
  "review.hide": "Hid a review",
  "review.delete": "Deleted a review",
  "settings.store": "Changed store settings",
  "settings.store_logo_set": "Changed the store logo",
  "settings.store_logo_remove": "Removed the store logo",
  "settings.delivery": "Changed delivery settings",
  "city.update": "Changed a city",
};

function permissionLabel(key: string): string {
  for (const g of PERMISSION_GROUPS) {
    const item = g.items.find((i) => i.key === key);
    if (item) return `${g.label}: ${item.label}`;
  }
  return key;
}

function details(row: ActivityRow): string {
  const m = row.meta ?? {};
  if (row.action === "user.create") return `${m.email} as ${m.role}`;
  if (row.action === "user.delete") return `${m.name} (${m.email})`;
  if (row.action === "user.role_change") return `${m.from} → ${m.to}`;
  if (row.action === "profile.update" || row.action === "profile.email_change") return `${m.from} → ${m.to}`;
  if (row.action === "profile.password_change") return m.otherDevicesSignedOut ? "Other devices signed out" : "";
  if (row.action === "user.permissions_change") {
    const list = (v: unknown) => (Array.isArray(v) ? v.map((k) => permissionLabel(String(k))).join(", ") : "");
    const added = list(m.added);
    const removed = list(m.removed);
    return [added ? `Added: ${added}` : "", removed ? `Removed: ${removed}` : ""].filter(Boolean).join(" · ");
  }
  if (row.action === "stock.adjust") return `${m.sku}: ${m.from} → ${m.to}${m.note ? ` (${m.note})` : ""}`;
  if (row.action === "inventory.threshold") return `${m.threshold} or fewer`;
  if (row.action === "banner.image_set" || row.action === "banner.image_remove") {
    const title = typeof m.title === "string" ? m.title : "";
    const slot = typeof m.slot === "string" ? m.slot : "";
    return title && slot ? `${title} (${slot})` : title || slot;
  }
  if (row.action.startsWith("order.")) {
    const extra = row.action === "order.cancelled" ? m.note : row.action === "order.confirmed" ? m.via : null;
    return `#${row.entityId ?? ""}${typeof extra === "string" && extra ? ` (${extra})` : ""}`;
  }
  if (row.action.startsWith("blacklist.")) return `${m.phone ?? row.entityId ?? ""}${typeof m.reason === "string" && m.reason ? ` (${m.reason})` : ""}`;
  if (row.action.startsWith("review.")) return `${m.product ?? ""} (${m.rating ?? "?"}★, ${m.customer ?? ""})`;
  if (row.action.startsWith("faq.") && typeof m.question === "string") return m.question;
  if (row.action === "settings.store" || row.action === "settings.delivery") {
    return Array.isArray(m.fields) ? m.fields.join(", ") : "";
  }
  if (row.action === "city.update") {
    const parts = [
      typeof m.codEnabled === "boolean" ? `COD ${m.codEnabled ? "on" : "off"}` : "",
      typeof m.isActive === "boolean" ? (m.isActive ? "active" : "inactive") : "",
    ].filter(Boolean);
    return `${m.name ?? ""}${parts.length ? ` (${parts.join(", ")})` : ""}`;
  }
  if (typeof m.name === "string") return m.name;
  if (typeof m.title === "string") return m.title;
  return "";
}

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, ActivityRow>();
const columns = helper.columns([
  helper.accessor("createdAt", { header: "When", cell: (info) => <span className="whitespace-nowrap text-muted-foreground">{formatDateTime(info.getValue())}</span> }),
  helper.accessor("userName", { header: "Who", cell: (info) => <span className="font-medium text-foreground">{info.getValue()}</span> }),
  helper.accessor("action", { header: "What", cell: (info) => actionLabels[info.getValue()] ?? info.getValue() }),
  helper.display({ id: "details", header: "Details", cell: (info) => <span className="text-muted-foreground">{details(info.row.original)}</span> }),
]);

export function ActivityTable({ rows }: { rows: ActivityRow[] }) {
  const table = useTable({ features, columns, data: rows, getRowId: (row) => String(row.id) });
  if (rows.length === 0) {
    return (
      <Empty className="bg-surface">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <History />
          </EmptyMedia>
          <EmptyTitle>No activity yet</EmptyTitle>
          <EmptyDescription>Sign-ins and team changes will show up here.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return (
    <>
      <DataTable table={table} label="Activity" className="hidden lg:block" />
      <ul className="flex flex-col divide-y rounded-xl bg-card shadow-card lg:hidden" aria-label="Activity">
        {rows.map((r) => (
          <li key={r.id} className="px-4 py-3">
            <p className="text-sm">
              <span className="font-medium">{r.userName}</span> {(actionLabels[r.action] ?? r.action).toLowerCase()}
            </p>
            {details(r) ? <p className="text-sm text-muted-foreground">{details(r)}</p> : null}
            <p className="mt-1 text-xs text-muted-foreground">{formatDateTime(r.createdAt)}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
