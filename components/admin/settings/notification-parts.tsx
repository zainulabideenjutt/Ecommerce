import { Fragment } from "react";
import { t } from "@/i18n";
import { cn } from "@/lib/utils";
import type { NotificationChannel, NotificationEvent } from "@/shared/notifications";

// Shared bits of the Notifications settings screens (Stitch: "Admin Notification Settings" / "Admin Edit Message").

export const eventLabel = (event: NotificationEvent) => t(`notifications.ui.event.${event}`);
export const eventWhen = (event: NotificationEvent) => t(`notifications.ui.when.${event}`);
export const channelLabel = (channel: NotificationChannel) => t(`notifications.ui.channel.${channel}`);

export const chipClass = "rounded bg-surface-mid px-1.5 py-0.5 font-mono text-[11px] text-foreground";

/** Template text with each {{variable}} drawn as a small mono chip. */
export function VariableText({ text, chip }: { text: string; chip?: string }) {
  const parts = text.split(/(\{\{\s*[a-z_]+\s*\}\})/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("{{") ? (
          <span key={i} className={cn(chipClass, chip)}>
            {part.replace(/\s+/g, "")}
          </span>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}
