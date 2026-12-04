"use client";

import Search from "lucide-react/icons/search";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { adminContentApi } from "@/client/admin-content";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import type { AdminCity } from "@/shared/content";

type Key = "codEnabled" | "isActive";

// Per-city switches: cash on delivery and whether the city shows at checkout. Each switch saves at once.
export function CityList({ cities: initial }: { cities: AdminCity[] }) {
  const [cities, setCities] = useState(initial);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? cities.filter((c) => c.name.toLowerCase().includes(q) || c.province.toLowerCase().includes(q)) : cities;
  }, [cities, query]);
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
          ? value ? "settings.ui.cities.codOn" : "settings.ui.cities.codOff"
          : value ? "settings.ui.cities.activeOn" : "settings.ui.cities.activeOff";
      toast.success(t(msgKey, { city: city.name }));
    } catch (e) {
      setCities((list) => list.map((c) => (c.id === city.id ? city : c)));
      toast.error(e instanceof Error ? e.message : t("content.ui.error"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t("settings.ui.cities.title")}</h2>
        </CardTitle>
        <CardDescription>{t("settings.ui.cities.description", { codOff, inactive })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <InputGroup className="sm:max-w-sm">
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
              return (
                <li key={c.id} data-testid={`city-row-${c.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
                  <div className="flex min-w-0 flex-1 basis-40 flex-col">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      {c.name}
                      {c.isActive ? null : <Badge variant="secondary">{t("settings.ui.cities.hiddenBadge")}</Badge>}
                    </span>
                    <span className="text-xs text-muted-foreground">{c.province}</span>
                  </div>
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
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
