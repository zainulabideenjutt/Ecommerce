"use client";

import { createColumnHelper, tableFeatures, useTable } from "@tanstack/react-table";
import CircleCheck from "lucide-react/icons/circle-check";
import CircleOff from "lucide-react/icons/circle-off";
import Pencil from "lucide-react/icons/pencil";
import Plus from "lucide-react/icons/plus";
import SearchX from "lucide-react/icons/search-x";
import Tag from "lucide-react/icons/tag";
import Tags from "lucide-react/icons/tags";
import Trash2 from "lucide-react/icons/trash-2";
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { adminFetch, ApiError } from "@/client/admin-api";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { DataTable } from "@/components/admin/data-table";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { TagWithCount } from "@/server/services/taxonomy";
import { FilterSelect, ListPager, ListSearch, ProductCountPill, SegmentedFilter } from "./list-controls";
import { paginate, useUrlFilters } from "./use-url-filters";

// FR-A2.6: tags are also created inside the product editor; this page adds, renames and removes them.
// Quick controls only (inline add, Popover rename), per the no-form-modal rule.

function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.fields.name?.[0] ?? err.message;
  return t("catalogList.failed");
}

function AddTag() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await adminFetch("/tags", { json: { name } });
      toast.success(t("catalogList.tags.added", { name: name.trim() }));
      setName("");
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2 rounded-xl bg-card p-3 shadow-card sm:flex-row sm:items-start sm:p-4" aria-label={t("catalogList.tags.addForm")}>
      <div className="flex flex-1 flex-col gap-1">
        <Label htmlFor="new-tag" className="sr-only">
          {t("catalogList.tags.newName")}
        </Label>
        <Input id="new-tag" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("catalogList.tags.newPlaceholder")} maxLength={40} aria-invalid={error ? true : undefined} />
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>
      <Button type="submit" disabled={pending || name.trim().length === 0}>
        <Plus />
        {pending ? t("catalogList.tags.adding") : t("catalogList.tags.add")}
      </Button>
    </form>
  );
}

function RenameTag({ tag }: { tag: TagWithCount }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(tag.name);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      await adminFetch(`/tags/${tag.id}`, { method: "PATCH", json: { name } });
      toast.success(t("catalogList.tags.renamed"));
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setName(tag.name);
          setError(null);
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={t("catalogList.tags.renameAria", { name: tag.name })}>
          <Pencil aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-(--radix-popover-content-available-height) w-72 max-w-[calc(100vw-2rem)] overflow-y-auto p-3">
        <PopoverHeader>
          <PopoverTitle>{t("catalogList.tags.renameTitle")}</PopoverTitle>
        </PopoverHeader>
        <form onSubmit={submit} className="flex flex-col gap-2">
          <Label htmlFor={`tag-name-${tag.id}`} className="sr-only">
            {t("catalogList.tags.name")}
          </Label>
          <Input id={`tag-name-${tag.id}`} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-invalid={error ? true : undefined} />
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setOpen(false)}>
              {t("catalogList.cancel")}
            </Button>
            <Button type="submit" size="sm" disabled={pending || name.trim().length === 0}>
              {pending ? t("catalogList.saving") : t("catalogList.save")}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function TagActions({ tag }: { tag: TagWithCount }) {
  const router = useRouter();
  return (
    <div className="flex shrink-0 items-center justify-end gap-1">
      <RenameTag tag={tag} />
      <ConfirmDialog
        trigger={
          <Button type="button" variant="ghost" size="icon" aria-label={t("catalogList.deleteAria", { name: tag.name })} className="text-muted-foreground hover:text-destructive">
            <Trash2 />
          </Button>
        }
        title={t("catalogList.deleteTitle", { name: tag.name })}
        description={
          tag.productCount === 0
            ? t("catalogList.cantUndo")
            : tag.productCount === 1
              ? t("catalogList.tags.deleteUsedOne")
              : t("catalogList.tags.deleteUsedMany", { count: tag.productCount })
        }
        confirmLabel={t("catalogList.tags.delete")}
        pendingLabel={t("catalogList.deleting")}
        danger
        onConfirm={async () => {
          await adminFetch(`/tags/${tag.id}`, { method: "DELETE" });
          toast.success(t("catalogList.deleted", { name: tag.name }));
          router.refresh();
        }}
      />
    </div>
  );
}

function Stat({ label, value, icon, accent }: { label: string; value: number; icon: ReactNode; accent?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl bg-card p-3 shadow-card sm:p-4">
      <div className="min-w-0">
        <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
        <dd className={cn("mt-0.5 text-2xl font-bold tabular-nums", accent && "text-brand")}>{value}</dd>
      </div>
      <span aria-hidden className={cn("hidden size-9 shrink-0 items-center justify-center rounded-lg sm:flex [&_svg]:size-5", accent ? "bg-brand-container text-brand-container-foreground" : "bg-surface-mid text-muted-foreground")}>
        {icon}
      </span>
    </div>
  );
}

const features = tableFeatures({});
const helper = createColumnHelper<typeof features, TagWithCount>();

const compare: Record<string, (a: TagWithCount, b: TagWithCount) => number> = {
  name: (a, b) => a.name.localeCompare(b.name),
  "name-desc": (a, b) => b.name.localeCompare(a.name),
  products: (a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name),
  newest: (a, b) => Number(b.createdAt) - Number(a.createdAt) || b.id - a.id,
};

export function TagManager({ tags, canViewProducts }: { tags: TagWithCount[]; canViewProducts: boolean }) {
  const { values, set, reset } = useUrlFilters({ q: "", show: "all", sort: "name" });
  const q = values.q.trim().toLowerCase();
  const filtered = tags
    .filter((tag) => (values.show === "used" ? tag.productCount > 0 : values.show === "unused" ? tag.productCount === 0 : true))
    .filter((tag) => !q || tag.name.toLowerCase().includes(q) || tag.slug.includes(q))
    .sort(compare[values.sort] ?? compare.name);
  const { rows, page, pages } = paginate(filtered, values.page);
  const used = tags.filter((tag) => tag.productCount > 0).length;
  const pill = (tag: TagWithCount) => <ProductCountPill count={tag.productCount} href={canViewProducts ? `/admin/products?tagId=${tag.id}` : undefined} />;

  const columns = helper.columns([
    helper.accessor("name", { header: t("catalogList.tags.colName"), cell: (info) => <span className="font-medium whitespace-normal">{info.getValue()}</span> }),
    helper.accessor("slug", { header: t("catalogList.tags.colSlug"), cell: (info) => <span className="font-mono text-xs whitespace-normal text-muted-foreground">{info.getValue()}</span> }),
    helper.accessor("productCount", { header: t("catalogList.tags.colProducts"), cell: (info) => pill(info.row.original) }),
    helper.display({
      id: "actions",
      header: () => <span className="block text-right">{t("catalogList.actions")}</span>,
      cell: (info) => <TagActions tag={info.row.original} />,
    }),
  ]);
  const table = useTable({ features, columns, data: rows, getRowId: (r) => String(r.id) });

  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-3 gap-2 sm:gap-4">
        <Stat label={t("catalogList.tags.total")} value={tags.length} icon={<Tag />} />
        <Stat label={t("catalogList.tags.inUse")} value={used} icon={<CircleCheck />} accent />
        <Stat label={t("catalogList.tags.unused")} value={tags.length - used} icon={<CircleOff />} />
      </dl>
      <AddTag />
      {tags.length === 0 ? (
        <Empty className="bg-surface">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Tags />
            </EmptyMedia>
            <EmptyTitle>{t("catalogList.tags.emptyTitle")}</EmptyTitle>
            <EmptyDescription>{t("catalogList.tags.emptyBody")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            <ListSearch label={t("catalogList.tags.search")} value={values.q} onChange={(v) => set({ q: v })} className="sm:w-64" />
            <SegmentedFilter
              label={t("catalogList.tags.show")}
              value={values.show}
              onChange={(v) => set({ show: v })}
              options={[
                { value: "all", label: t("catalogList.all") },
                { value: "used", label: t("catalogList.tags.inUse") },
                { value: "unused", label: t("catalogList.tags.unused") },
              ]}
            />
            <FilterSelect
              label={t("catalogList.sort")}
              value={values.sort in compare ? values.sort : "name"}
              onChange={(v) => set({ sort: v })}
              className="sm:ml-auto sm:w-44"
              options={[
                { value: "name", label: t("catalogList.sortNameAsc") },
                { value: "name-desc", label: t("catalogList.sortNameDesc") },
                { value: "products", label: t("catalogList.sortProducts") },
                { value: "newest", label: t("catalogList.sortNewest") },
              ]}
            />
          </div>
          {filtered.length === 0 ? (
            <Empty className="bg-surface">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <SearchX />
                </EmptyMedia>
                <EmptyTitle>{t("catalogList.tags.noMatchTitle")}</EmptyTitle>
                <EmptyDescription>{t("catalogList.noMatchBody")}</EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button type="button" variant="outline" onClick={reset}>
                  {t("catalogList.clear")}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <>
              <DataTable table={table} label={t("catalogList.tags.listLabel")} className="hidden lg:block" rowTestId={(tag) => `tag-row-${tag.slug}`} />
              <ul className="flex flex-col gap-2.5 lg:hidden" aria-label={t("catalogList.tags.listLabel")}>
                {rows.map((tag) => (
                  <li key={tag.id} data-testid={`tag-row-${tag.slug}`} className="flex items-center gap-2 rounded-xl bg-card p-3 shadow-card">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium wrap-break-word">{tag.name}</p>
                      <p className="truncate font-mono text-xs text-muted-foreground">{tag.slug}</p>
                    </div>
                    {pill(tag)}
                    <TagActions tag={tag} />
                  </li>
                ))}
              </ul>
              <ListPager
                label={t("catalogList.tags.pages")}
                summary={t("catalogList.tags.showing", { shown: rows.length, total: filtered.length })}
                page={page}
                pages={pages}
                onPage={(n) => set({ page: String(n) })}
              />
            </>
          )}
        </>
      )}
    </div>
  );
}
