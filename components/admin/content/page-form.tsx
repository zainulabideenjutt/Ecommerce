"use client";

import { useForm } from "@tanstack/react-form";
import Trash2 from "lucide-react/icons/trash-2";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { adminContentApi } from "@/client/admin-content";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { PagePreview, useCleanedHtml } from "@/components/admin/content/page-preview";
import { SearchResultPreview, ShareCardPreview, type SeoListing } from "@/components/admin/seo-preview";
import { SaveBar } from "@/components/admin/content/save-bar";
import { SwitchField } from "@/components/admin/fields";
import { FormField } from "@/components/admin/form-field";
import { RichTextEditor } from "@/components/admin/rich-text-editor";
import { schemaValidator, useFormErrors } from "@/components/admin/catalog/use-form-errors";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldError, FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { t } from "@/i18n";
import { pageInputSchema, type PageDetail } from "@/shared/content";
import { slugify } from "@/shared/slug";

export function DeletePageButton({ id, title }: { id: number; title: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      trigger={
        <Button type="button" variant="outline" className="text-destructive hover:text-destructive">
          <Trash2 aria-hidden />
          {t("content.ui.delete")}
        </Button>
      }
      title={t("content.ui.pages.deleteTitle", { title })}
      description={t("content.ui.pages.deleteBody")}
      confirmLabel={t("content.ui.pages.deleteConfirm")}
      pendingLabel={t("content.ui.deleting")}
      danger
      onConfirm={async () => {
        await adminContentApi.deletePage(id);
        toast.success(t("content.ui.pages.deleted", { title }));
        router.push("/admin/pages");
        router.refresh();
      }}
    />
  );
}

const optional = (v: string) => (v.trim() === "" ? null : v.trim());

// FR-11.1: title, URL, rich text body and SEO fields. The server sanitizes the HTML on save.
export function PageForm({ page, host }: { page?: PageDetail; host: string }) {
  const router = useRouter();
  const errors = useFormErrors();
  const system = page?.isSystem ?? false;

  const form = useForm({
    defaultValues: {
      title: page?.title ?? "",
      slug: page?.slug ?? "",
      bodyHtml: page?.bodyHtml ?? "",
      metaTitle: page?.metaTitle ?? "",
      metaDescription: page?.metaDescription ?? "",
      isPublished: page?.isPublished ?? true,
    },
    validators: { onSubmit: schemaValidator(pageInputSchema) },
    onSubmit: async ({ value }) => {
      errors.reset();
      const body = {
        title: value.title,
        slug: system ? undefined : optional(value.slug),
        bodyHtml: value.bodyHtml,
        metaTitle: optional(value.metaTitle),
        metaDescription: optional(value.metaDescription),
        isPublished: value.isPublished,
      };
      try {
        if (page) {
          await adminContentApi.updatePage(page.id, body);
          toast.success(t("content.ui.pages.saved"));
        } else {
          await adminContentApi.createPage(body);
          toast.success(t("content.ui.pages.added"));
        }
        router.push("/admin/pages");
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
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="flex min-w-0 flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("content.ui.pages.contentCard")}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <form.Field name="title">
                {(field) => (
                  <FormField id="page-title" label={t("content.ui.pages.titleField")} errors={errors.errorsFor("title", field.state.meta.errors)}>
                    <Input id="page-title" autoComplete="off" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} />
                  </FormField>
                )}
              </form.Field>
              <form.Field name="slug">
                {(field) => (
                  <FormField
                    id="page-slug"
                    label={t("content.ui.pages.slug")}
                    hint={system ? t("content.ui.pages.slugSystemHint") : t("content.ui.pages.slugHint")}
                    errors={errors.errorsFor("slug", field.state.meta.errors)}
                  >
                    <Input
                      id="page-slug"
                      autoComplete="off"
                      autoCapitalize="none"
                      readOnly={system}
                      aria-readonly={system || undefined}
                      className={system ? "bg-muted text-muted-foreground" : undefined}
                      value={field.state.value}
                      onChange={(e) => field.handleChange(e.target.value)}
                    />
                  </FormField>
                )}
              </form.Field>
            </div>
            <form.Field name="bodyHtml">
              {(field) => {
                const issues = errors.errorsFor("bodyHtml", field.state.meta.errors);
                const first = issues.map((i) => (typeof i === "string" ? i : i?.message)).find(Boolean);
                return (
                  <div className="flex flex-col gap-1.5">
                    <RichTextEditor
                      id="page-body"
                      label={t("content.ui.pages.body")}
                      value={field.state.value}
                      onChange={field.handleChange}
                      describedBy={first ? "page-body-error" : undefined}
                    />
                    {first ? (
                      <FieldError id="page-body-error" role="alert">
                        {first}
                      </FieldError>
                    ) : null}
                  </div>
                );
              }}
            </form.Field>
            <form.Field name="isPublished">
              {(field) => (
                <SwitchField
                  id="page-published"
                  label={t("content.ui.pages.publishedField")}
                  hint={t("content.ui.pages.publishedHint")}
                  checked={field.state.value}
                  onCheckedChange={field.handleChange}
                />
              )}
            </form.Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2>{t("content.ui.pages.seoCard")}</h2>
          </CardTitle>
          <CardDescription>{t("content.ui.pages.seoHint")}</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <form.Field name="metaTitle">
              {(field) => (
                <FormField id="page-meta-title" label={t("content.ui.pages.metaTitle")} hint={t("content.ui.pages.counter", { count: field.state.value.length, max: 70 })} errors={errors.errorsFor("metaTitle", field.state.meta.errors)}>
                  <Input id="page-meta-title" autoComplete="off" maxLength={70} value={field.state.value} onChange={(e) => field.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
            <form.Field name="metaDescription">
              {(field) => (
                <FormField
                  id="page-meta-description"
                  label={t("content.ui.pages.metaDescription")}
                  hint={t("content.ui.pages.counter", { count: field.state.value.length, max: 170 })}
                  errors={errors.errorsFor("metaDescription", field.state.meta.errors)}
                >
                  <Textarea id="page-meta-description" rows={3} maxLength={170} value={field.state.value} onChange={(e) => field.handleChange(e.target.value)} />
                </FormField>
              )}
            </form.Field>
          </FieldGroup>
        </CardContent>
      </Card>
        </div>

        <form.Subscribe selector={(s) => s.values}>
          {(values) => <PagePreviews values={values} page={page} host={host} />}
        </form.Subscribe>
      </div>

      <SaveBar
        formError={errors.formError}
        idleText={t("content.ui.unsavedHint")}
        cancelHref="/admin/pages"
        submit={
          <form.Subscribe selector={(s) => s.isSubmitting}>
            {(isSubmitting) => (
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? <Spinner /> : null}
                {isSubmitting ? t("content.ui.saving") : page ? t("content.ui.pages.save") : t("content.ui.pages.add")}
              </Button>
            )}
          </form.Subscribe>
        }
      />
    </form>
  );
}

/** First words of the body, roughly what a search engine picks when there is no SEO description. */
function excerpt(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 170);
}

function PagePreviews({
  values,
  page,
  host,
}: {
  values: { title: string; slug: string; bodyHtml: string; metaTitle: string; metaDescription: string; isPublished: boolean };
  page?: PageDetail;
  host: string;
}) {
  const html = useCleanedHtml(values.bodyHtml, page?.bodyHtml ?? "");
  const slug = page?.isSystem ? page.slug : slugify(values.slug || values.title) || t("content.ui.preview.slugPlaceholder");
  const listing: SeoListing = {
    host,
    path: ["pages", slug],
    title: values.metaTitle.trim() || values.title.trim() || t("content.ui.preview.untitled"),
    description: values.metaDescription.trim() || excerpt(html) || t("seo.preview.noDescription"),
  };
  return (
    <aside aria-label={t("content.ui.preview.aria")} className="flex min-w-0 flex-col gap-6">
      <PagePreview
        title={values.title}
        html={html}
        address={`${host}/pages/${slug}`}
        updatedAt={page?.updatedAt}
        liveHref={page?.isPublished ? `/pages/${page.slug}` : undefined}
      />
      <SearchResultPreview listing={listing} note={values.metaDescription.trim() ? undefined : t("seo.preview.autoDescription")} />
      <ShareCardPreview listing={listing} />
    </aside>
  );
}
