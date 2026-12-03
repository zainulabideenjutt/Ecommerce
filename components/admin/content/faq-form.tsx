"use client";

import { useForm } from "@tanstack/react-form";
import Trash2 from "lucide-react/icons/trash-2";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { adminContentApi } from "@/client/admin-content";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { SaveBar } from "@/components/admin/content/save-bar";
import { SwitchField } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { schemaValidator, useFormErrors } from "@/components/admin/catalog/use-form-errors";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { faqInputSchema, type FaqRow } from "@/shared/content";

export function DeleteFaqButton({ id, question }: { id: number; question: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="text-destructive hover:text-destructive">
          <Trash2 aria-hidden />
          {t("content.ui.delete")}
        </Button>
      }
      title={t("content.ui.faqs.deleteTitle")}
      description={question}
      confirmLabel={t("content.ui.faqs.deleteConfirm")}
      pendingLabel={t("content.ui.deleting")}
      danger
      onConfirm={async () => {
        await adminContentApi.deleteFaq(id);
        toast.success(t("content.ui.faqs.deleted"));
        router.push("/admin/faqs");
        router.refresh();
      }}
    />
  );
}

// FR-11.1: one question and its plain-text answer (line breaks are kept on the FAQ page).
export function FaqForm({ faq }: { faq?: FaqRow }) {
  const router = useRouter();
  const errors = useFormErrors();
  const form = useForm({
    defaultValues: { question: faq?.question ?? "", answer: faq?.answer ?? "", isActive: faq?.isActive ?? true },
    validators: { onSubmit: schemaValidator(faqInputSchema) },
    onSubmit: async ({ value }) => {
      errors.reset();
      try {
        if (faq) {
          await adminContentApi.updateFaq(faq.id, value);
          toast.success(t("content.ui.faqs.saved"));
        } else {
          await adminContentApi.createFaq(value);
          toast.success(t("content.ui.faqs.added"));
        }
        router.push("/admin/faqs");
        router.refresh();
      } catch (e) {
        errors.fromError(e);
      }
    },
  });

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.handleSubmit();
      }}
      className="flex flex-col gap-6"
    >
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("content.ui.faqs.card")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <form.Field name="question">
              {(field) => (
                <FormField id="faq-question" label={t("content.ui.faqs.question")} errors={errors.errorsFor("question", field.state.meta.errors)}>
                  <Input id="faq-question" autoComplete="off" maxLength={200} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
            <form.Field name="answer">
              {(field) => (
                <FormField id="faq-answer" label={t("content.ui.faqs.answer")} hint={t("content.ui.faqs.answerHint")} errors={errors.errorsFor("answer", field.state.meta.errors)}>
                  <Textarea id="faq-answer" rows={6} maxLength={2000} value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
            <form.Field name="isActive">
              {(field) => (
                <SwitchField id="faq-active" label={t("content.ui.faqs.active")} hint={t("content.ui.faqs.activeHint")} checked={field.state.value} onCheckedChange={field.handleChange} />
              )}
            </form.Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <SaveBar
        formError={errors.formError}
        idleText={t("content.ui.unsavedHint")}
        cancelHref="/admin/faqs"
        submit={
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(isSubmitting) => (
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? <Spinner /> : null}
                {isSubmitting ? t("content.ui.saving") : faq ? t("content.ui.faqs.save") : t("content.ui.faqs.add")}
              </Button>
            )}
          </form.Subscribe>
        }
      />
    </form>
  );
}
