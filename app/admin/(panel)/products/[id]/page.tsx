import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NoAccess, PageHeader } from "@/components/admin/admin-shell";
import { BackBar } from "@/components/admin/crumbs";
import { editorLookups } from "@/components/admin/catalog/lookups";
import { ProductActions } from "@/components/admin/catalog/product-actions";
import { ProductEditor } from "@/components/admin/catalog/product-editor";
import { ProductPhotos } from "@/components/admin/catalog/product-photos";
import { Badge } from "@/components/ui/badge";
import { requireStaffPage } from "@/server/auth/page";
import { getDb } from "@/server/db/client";
import { AppError } from "@/server/lib/errors";
import { getProduct, type AdminProduct } from "@/server/services/products";

export const metadata: Metadata = { title: "Edit product" };

const statusLabel = { draft: "Draft", published: "Published", hidden: "Hidden" } as const;

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireStaffPage();
  if (staff.role !== "admin") return <NoAccess />;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const db = getDb();
  let product: AdminProduct;
  try {
    product = getProduct(db, id);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  }
  return (
    <>
      <BackBar
        href="/admin/products"
        label="Back to products"
        crumbs={[{ label: "Products", href: "/admin/products" }, { label: product.name }]}
      />
      <PageHeader
        title={product.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <Badge variant={product.status === "published" ? "success" : product.status === "hidden" ? "outline" : "secondary"}>{statusLabel[product.status]}</Badge>
            <span>{product.category.name}</span>
          </span>
        }
        action={<ProductActions id={product.id} name={product.name} />}
      />
      <div className="flex flex-col gap-6">
        <ProductPhotos productId={product.id} productName={product.name} initial={product.images} />
        <ProductEditor key={product.updatedAt} product={product} lookups={editorLookups(db)} />
      </div>
    </>
  );
}
