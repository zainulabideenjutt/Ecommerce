"use client";

import Check from "lucide-react/icons/check";
import X from "lucide-react/icons/x";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { errorText } from "@/client/admin-orders";
import { adminReturnsApi } from "@/client/admin-returns";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";

// FR-R.5: approve or reject a request, with an optional note to the customer.
// Reject asks first (destructive); approve doesn't.
export function ReturnDecision({ id }: { id: number }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function approve() {
    setBusy(true);
    setError(null);
    try {
      await adminReturnsApi.approve(id, { note: note.trim() || null });
      toast.success(t("returns.ui.approved", { id }));
      router.refresh();
    } catch (e) {
      setError(errorText(e, t("adminOrders.ui.actionFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function reject() {
    await adminReturnsApi.reject(id, { note: note.trim() || null });
    toast.success(t("returns.ui.rejected", { id }));
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <Field>
        <FieldLabel htmlFor="return-note">{t("returns.ui.noteLabel")}</FieldLabel>
        <Textarea id="return-note" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("returns.ui.notePlaceholder")} />
        {error ? <FieldError>{error}</FieldError> : null}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Button type="button" className="h-11 lg:h-10" disabled={busy} onClick={() => void approve()}>
          {busy ? <Spinner /> : <Check aria-hidden />}
          {t("returns.ui.approve")}
        </Button>
        <ConfirmDialog
          trigger={
            <Button type="button" variant="outline" className="h-11 border-destructive/60 text-destructive hover:bg-destructive-soft hover:text-destructive lg:h-10" disabled={busy}>
              <X aria-hidden />
              {t("returns.ui.reject")}
            </Button>
          }
          title={t("returns.ui.rejectTitle", { id })}
          description={t("returns.ui.rejectBody")}
          confirmLabel={t("returns.ui.reject")}
          pendingLabel={t("returns.ui.rejecting")}
          cancelLabel={t("returns.ui.keep")}
          danger
          onConfirm={reject}
        />
      </div>
    </div>
  );
}
