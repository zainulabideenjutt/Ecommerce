"use client";

import PackageCheck from "lucide-react/icons/package-check";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { adminReturnsApi } from "@/client/admin-returns";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";

// FR-R.2, FR-A3.5: the parcel is back at the store → Returned, stock restored (asks first: it can't be undone).
export function ReceivedBackButton({ orderId, orderNumber }: { orderId: number; orderNumber: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="h-11 lg:h-10">
          <PackageCheck aria-hidden />
          {t("returns.ui.markReceived")}
        </Button>
      }
      title={t("returns.ui.markReceivedTitle", { number: orderNumber })}
      description={t("returns.ui.markReceivedBody")}
      confirmLabel={t("returns.ui.markReceived")}
      pendingLabel={t("returns.ui.markingReceived")}
      cancelLabel={t("returns.ui.notYet")}
      onConfirm={async () => {
        await adminReturnsApi.receivedBack(orderId, { note: note.trim() || null });
        toast.success(t("returns.ui.markedReceived", { number: orderNumber }));
        setNote("");
        router.refresh();
      }}
    >
      <Field>
        <FieldLabel htmlFor="received-note">{t("returns.ui.receivedNote")}</FieldLabel>
        <Textarea id="received-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </ConfirmDialog>
  );
}
