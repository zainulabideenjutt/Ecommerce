"use client";

import Lock from "lucide-react/icons/lock";
import ShieldCheck from "lucide-react/icons/shield-check";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import {
  ADMIN_ONLY_AREAS,
  ALL_PERMISSIONS,
  DEFAULT_STAFF_PERMISSIONS,
  isDefaultPermissionSet,
  normalizePermissions,
  PERMISSION_GROUPS,
  type Permission,
} from "@/shared/permissions";

const checkboxBrand =
  "data-checked:border-brand data-checked:bg-brand data-checked:text-brand-foreground dark:data-checked:bg-brand";
// Some but not all ticked: a dash instead of the tick.
const checkboxMixed =
  "data-[state=indeterminate]:border-brand data-[state=indeterminate]:bg-brand dark:data-[state=indeterminate]:bg-brand data-[state=indeterminate]:[&_svg]:hidden data-[state=indeterminate]:before:h-0.5 data-[state=indeterminate]:before:w-2 data-[state=indeterminate]:before:rounded-full data-[state=indeterminate]:before:bg-brand-foreground data-[state=indeterminate]:before:content-['']";

/** "Default access · 9 of 22" or "Custom · 11 of 22" (Stitch "Access & permissions" chip). */
export function accessSummary(permissions: readonly Permission[]): string {
  const label = isDefaultPermissionSet(permissions)
    ? "Default access"
    : "Custom";
  return `${label} · ${permissions.length} of ${ALL_PERMISSIONS.length}`;
}

// FR-A8.3: the admin ticks what a staff member may see and do. Stitch screens
// "Admin Add Team Member" / "Admin Edit Team Member", card "Access & permissions".
export function PermissionsCard({
  role,
  value,
  onChange,
  firstName,
  readOnlyNote,
}: {
  role: "admin" | "staff";
  value: Permission[];
  onChange: (next: Permission[]) => void;
  /** Used in the description ("Choose what Bilal can see and do"). */
  firstName?: string;
  /** Shown instead of the checklist when the access can't be changed here. */
  readOnlyNote?: string;
}) {
  if (role === "admin" || readOnlyNote) {
    return (
      <Card data-testid="permissions-card">
        <CardHeader>
          <CardTitle>
            <h2>Access &amp; permissions</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p
            className="flex items-center gap-2 text-sm text-muted-foreground"
            data-testid="permissions-full-access"
          >
            <ShieldCheck aria-hidden className="size-4 text-brand" />
            {readOnlyNote ?? "Admins have full access to everything."}
          </p>
        </CardContent>
      </Card>
    );
  }

  const selected = new Set(value);
  const set = (keys: readonly Permission[], on: boolean) => {
    const next = new Set(value);
    for (const k of keys) {
      if (on) next.add(k);
      else next.delete(k);
    }
    onChange(normalizePermissions([...next]));
  };

  return (
    <Card data-testid="permissions-card">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle>
            <h2>Access &amp; permissions</h2>
          </CardTitle>
          <CardDescription>
            {firstName
              ? `Choose what ${firstName} can see and do. New staff start with the default set.`
              : "New staff start with the default permissions below. Tick or untick to give extra access or take some away."}
          </CardDescription>
        </div>
        {/* Below the description on phones, top right from 640px (Stitch). */}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Badge
            variant="outline"
            className="tabular-nums"
            data-testid="permissions-summary"
          >
            {accessSummary(value)}
          </Badge>
          <Button
            type="button"
            variant="ghost"
            className="text-brand"
            onClick={() => onChange([...DEFAULT_STAFF_PERMISSIONS])}
            disabled={isDefaultPermissionSet(value)}
          >
            Reset to defaults
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {PERMISSION_GROUPS.map((group) => {
          const keys = group.items.map((i) => i.key) as Permission[];
          const count = keys.filter((k) => selected.has(k)).length;
          const all = count === keys.length;
          const groupId = `perm-group-${group.id}`;
          return (
            <fieldset
              key={group.id}
              className="overflow-hidden rounded-xl border"
              data-testid={groupId}
            >
              <legend className="sr-only">{group.label}</legend>
              <div className="flex items-center justify-between gap-3 border-b bg-surface px-4 py-2">
                <div className="flex items-center gap-2.5">
                  <span className="text-sm font-semibold">{group.label}</span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {count} of {keys.length}
                  </span>
                </div>
                <label className="flex min-h-11 items-center gap-2 text-xs text-muted-foreground lg:min-h-9">
                  <span className="sr-only sm:not-sr-only">All</span>
                  <Checkbox
                    aria-label={`Select all ${group.label} permissions`}
                    className={cn(checkboxBrand, checkboxMixed)}
                    checked={all ? true : count > 0 ? "indeterminate" : false}
                    onCheckedChange={() => set(keys, !all)}
                  />
                </label>
              </div>
              <div className="grid gap-1 p-2 md:grid-cols-2">
                {group.items.map((item) => {
                  const id = `perm-${item.key.replace(".", "-")}`;
                  return (
                    <label
                      key={item.key}
                      htmlFor={id}
                      className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg p-2.5 hover:bg-surface"
                    >
                      <Checkbox
                        id={id}
                        name="permissions"
                        value={item.key}
                        className={cn("mt-0.5", checkboxBrand)}
                        checked={selected.has(item.key)}
                        onCheckedChange={(on) => set([item.key], on === true)}
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">
                            {item.label}
                          </span>
                          {item.default ? (
                            <span className="rounded bg-surface-mid px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                              Default
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 text-xs text-muted-foreground">
                          {item.hint}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}

        <div
          className="overflow-hidden rounded-xl border bg-surface/70 opacity-80"
          data-testid="perm-group-admin-only"
        >
          <div className="flex items-center justify-between gap-3 border-b px-4 py-2.5">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Lock aria-hidden className="size-4 text-muted-foreground" />
              Admin only
            </span>
            <Checkbox
              aria-label="Admin only areas (locked)"
              disabled
              checked={false}
            />
          </div>
          <p className="px-4 py-3 text-xs text-muted-foreground">
            {ADMIN_ONLY_AREAS.join(", ")} — only admins can access these.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
