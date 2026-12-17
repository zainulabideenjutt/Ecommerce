"use client";

import Bell from "lucide-react/icons/bell";
import Send from "lucide-react/icons/send";
import { useState } from "react";
import { toast } from "sonner";
import { adminPushApi } from "@/client/admin-notifications";
import { enableBrowserPush, isPushSupported } from "@/client/push";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { AdminPushDTO } from "@/shared/push";

// Summary card at the top of Settings → Notifications for free browser Web Push alerts.
export function PushStatusBanner({ push }: { push: AdminPushDTO }) {
  const [state, setState] = useState(push);
  const [toggling, setToggling] = useState(false);
  const [testing, setTesting] = useState(false);

  async function handleToggle(enabled: boolean) {
    if (toggling) return;
    const prev = state;
    setToggling(true);
    setState((s) => ({ ...s, enabled }));
    try {
      const updated = await adminPushApi.setEnabled(enabled);
      setState(updated);
      toast.success(t(enabled ? "push.admin.enabledToast" : "push.admin.disabledToast"));
    } catch (e) {
      setState(prev);
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setToggling(false);
    }
  }

  async function handleSendTest() {
    if (testing) return;
    if (!isPushSupported()) {
      toast.error(t("push.admin.testUnsupported"));
      return;
    }
    setTesting(true);
    try {
      const subResult = await enableBrowserPush();
      if (subResult.status === "denied") {
        toast.error(t("push.admin.testBlocked"));
        return;
      }
      if (subResult.status !== "enabled") {
        toast.error(t("push.admin.hintOff"));
        return;
      }
      await adminPushApi.sendTest(subResult.endpoint);
      setState((s) => ({ ...s, subscriberCount: Math.max(1, s.subscriberCount) }));
      toast.success(t("push.admin.testSent"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setTesting(false);
    }
  }

  const countLabel =
    state.subscriberCount === 1
      ? t("push.admin.subscriberOne")
      : t("push.admin.subscribers", { count: state.subscriberCount.toLocaleString("en-PK") });

  return (
    <Card className="mb-6" data-testid="push-status-banner">
      <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          <span
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"
          >
            <Bell className="size-5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold">{t("push.admin.title")}</h2>
              <Badge
                className={cn(
                  state.enabled
                    ? "bg-brand-container text-brand-container-foreground"
                    : "bg-warning-soft text-warning-soft-foreground",
                )}
              >
                {state.enabled ? t("push.admin.active") : t("push.admin.paused")}
              </Badge>
              <span className="text-xs text-muted-foreground tabular-nums">· {countLabel}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {state.enabled ? t("push.admin.hintOn") : t("push.admin.hintOff")}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 shrink-0">
          <Button
            type="button"
            variant="outline"
            disabled={testing || !state.enabled}
            onClick={() => void handleSendTest()}
            data-testid="push-send-test"
            className="min-h-11 lg:h-9 lg:min-h-0"
          >
            {testing ? <Spinner /> : <Send aria-hidden className="size-4" />}
            {testing ? t("push.admin.sendingTest") : t("push.admin.sendTest")}
          </Button>
          <span className="flex min-h-11 min-w-11 items-center justify-center">
            <Switch
              checked={state.enabled}
              disabled={toggling}
              onCheckedChange={(checked) => void handleToggle(checked)}
              aria-label={t("push.admin.toggleLabel")}
              data-testid="push-enabled-switch"
            />
          </span>
        </div>
      </CardContent>
    </Card>
  );
}
