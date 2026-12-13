"use client";

import Search from "lucide-react/icons/search";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { adminContentApi } from "@/client/admin-content";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import type { AdminCity } from "@/shared/content";
import type { DeliveryZone } from "@/shared/delivery";

type Key = "codEnabled" | "isActive";

// Per-city switches and zone assignment (Stitch: "Zain Wear — Admin Delivery Settings with Zones").
// Each switch or zone change saves immediately.
export function CityList({ cities: initial, zones }: { cities: AdminCity[]; zones: DeliveryZone[] }) {
  const router = useRouter();
  const [cities, setCities] = useState(initial);
  const [query, setQuery] = useState("");
  const [zoneFilter, setZoneFilter] = useState<string>("all");
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    setCities(initial);
  }, [initial]);

  const defaultZone = useMemo(() => zones.find((z) => z.isDefault) ?? null, [zones]);
  const zoneById = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);

  const effectiveZoneId = (city: AdminCity): number | null => city.zoneId ?? defaultZone?.id ?? null;

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cities.filter((c) => {
      const matchesSearch = !q || c.name.toLowerCase().includes(q) || c.province.toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (zoneFilter === "all") return true;
      return String(effectiveZoneId(c) ?? "") === zoneFilter;
    });
  }, [cities, query, zoneFilter, defaultZone]);

  const codOff = cities.filter((c) => !c.codEnabled).length;
  const inactive = cities.filter((c) => !c.isActive).length;

  async function toggle(city: AdminCity, key: Key, value: boolean) {
    const tag = `${city.id}-${key}`;
    setBusy(tag);
    setCities((list) => list.map((c) => (c.id === city.id ? { ...c, [key]: value } : c)));
    try {
      const updated = await adminContentApi.updateCity(city.id, { [key]: value });
      setCities((list) => list.map((c) => (c.id === city.id ? updated : c)));
      const msgKey =
        key === "codEnabled"
          ? value
            ? "settings.ui.cities.codOn"
            : "settings.ui.cities.codOff"
          : value
            ? "settings.ui.cities.activeOn"
            : "settings.ui.cities.activeOff";
      toast.success(t(msgKey, { city: city.name }));
    } catch (e) {
      setCities((list) => list.map((c) => (c.id === city.id ? city : c)));
      toast.error(e instanceof Error ? e.message : t("content.ui.error"));
    } finally {
      setBusy(null);
    }
  }

  async function changeZone(city: AdminCity, selectedId: string) {
    const targetId = Number(selectedId);
    // Picking the default zone clears any explicit override so the city follows the default.
    const nextZoneId = defaultZone && targetId === defaultZone.id ? null : targetId;
    if (nextZoneId === city.zoneId) return;

    const tag = `${city.id}-zone`;
    setBusy(tag);
    setCities((list) => list.map((c) => (c.id === city.id ? { ...c, zoneId: nextZoneId } : c)));
    try {
      const updated = await adminContentApi.updateCity(city.id, { zoneId: nextZoneId });
      setCities((list) => list.map((c) => (c.id === city.id ? updated : c)));
      const zoneName = zoneById.get(targetId)?.name ?? "";
      toast.success(t("settings.ui.cities.zoneSaved", { city: city.name, zone: zoneName }));
      router.refresh();
    } catch (e) {
      setCities((list) => list.map((c) => (c.id === city.id ? city : c)));
      toast.error(e instanceof Error ? e.message : t("content.ui.error"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle>
            <h2>{t("settings.ui.cities.title")}</h2>
          </CardTitle>
          <CardDescription>{t("settings.ui.cities.description", { codOff, inactive })}</CardDescription>
        </div>
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <InputGroup className="w-full sm:w-56">
            <InputGroupAddon>
              <Search aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              aria-label={t("settings.ui.cities.search")}
              placeholder={t("settings.ui.cities.search")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </InputGroup>
          {zones.length > 0 ? (
            <Select value={zoneFilter} onValueChange={setZoneFilter}>
              <SelectTrigger aria-label={t("settings.ui.cities.zoneFilterAria")} className="w-full sm:w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("settings.ui.cities.allZones")}</SelectItem>
                {zones.map((z) => (
                  <SelectItem key={z.id} value={String(z.id)}>
                    {z.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="sr-only" role="status">
          {t("settings.ui.cities.shown", { count: shown.length })}
        </p>
        {shown.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("settings.ui.cities.none")}</p>
        ) : (
          <ul className="max-h-[32rem] divide-y overflow-y-auto rounded-lg bg-surface px-3" aria-label={t("settings.ui.cities.title")}>
            {shown.map((c) => {
              const codId = `city-${c.id}-cod`;
              const activeId = `city-${c.id}-active`;
              const currentZone = effectiveZoneId(c);
              return (
                <li
                  key={c.id}
                  data-testid={`city-row-${c.id}`}
                  className="flex flex-col justify-between gap-2.5 px-2 py-2.5 sm:flex-row sm:flex-wrap sm:items-center"
                >
                  <div className="flex min-w-0 flex-1 basis-36 flex-col">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {c.name}
                      {c.isActive ? null : <Badge variant="secondary">{t("settings.ui.cities.hiddenBadge")}</Badge>}
                    </span>
                    <span className="text-xs text-muted-foreground">{c.province}</span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-4 sm:justify-end">
                    {zones.length > 0 && currentZone !== null ? (
                      <Select
                        value={String(currentZone)}
                        disabled={busy === `${c.id}-zone`}
                        onValueChange={(v) => void changeZone(c, v)}
                      >
                        <SelectTrigger
                          size="sm"
                          aria-label={t("settings.ui.cities.zoneSelectAria", { city: c.name })}
                          className="w-full sm:w-44"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {zones.map((z) => (
                            <SelectItem key={z.id} value={String(z.id)}>
                              {z.isDefault ? t("settings.ui.cities.defaultOption", { name: z.name }) : z.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : null}
                    <div className="flex items-center gap-4">
                      <Label htmlFor={codId} className="flex min-h-11 items-center gap-2 text-sm font-normal lg:min-h-8">
                        <Switch
                          id={codId}
                          aria-label={t("settings.ui.cities.codAria", { city: c.name })}
                          checked={c.codEnabled}
                          disabled={busy === `${c.id}-codEnabled`}
                          onCheckedChange={(v) => void toggle(c, "codEnabled", v)}
                        />
                        {t("settings.ui.cities.cod")}
                      </Label>
                      <Label htmlFor={activeId} className="flex min-h-11 items-center gap-2 text-sm font-normal lg:min-h-8">
                        <Switch
                          id={activeId}
                          aria-label={t("settings.ui.cities.activeAria", { city: c.name })}
                          checked={c.isActive}
                          disabled={busy === `${c.id}-isActive`}
                          onCheckedChange={(v) => void toggle(c, "isActive", v)}
                        />
                        {t("settings.ui.cities.active")}
                      </Label>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
