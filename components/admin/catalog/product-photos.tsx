"use client";

import GripVertical from "lucide-react/icons/grip-vertical";
import ImagePlus from "lucide-react/icons/image-plus";
import LoaderCircle from "lucide-react/icons/loader-circle";
import Trash2 from "lucide-react/icons/trash-2";
import TriangleAlert from "lucide-react/icons/triangle-alert";
import { useEffect, useRef, useState } from "react";
import { prepareUploadImage, prepareUploadImageVariants } from "@/client/image-webp";
import { ConfirmDialog } from "@/components/admin/confirm-dialog";
import { FileDropArea, FilePickerButton, type FileReject } from "@/components/admin/file-picker";
import { SortableGrid, SortableHandle } from "@/components/admin/sortable-grid";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toast } from "sonner";
import { adminFetch } from "@/client/admin-api";
import type { ProductImageRow } from "@/server/services/images";
import { IMAGE_SIZES, PRODUCT_MAX_IMAGES, UPLOAD_MAX_BYTES, UPLOAD_MAX_FILES, UPLOAD_TYPES } from "@/shared/images";

// FR-A2.1: multiple photos, drag to reorder; the first is the main photo. NFR-4: the
// server makes WebP sizes in the background, so new photos show "Preparing" briefly.
export function ProductPhotos({ productId, productName, initial }: { productId: number; productName: string; initial: ProductImageRow[] }) {
  const [images, setImages] = useState(initial);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const polling = useRef(false);

  const processing = images.some((i) => i.status === "processing");
  useEffect(() => {
    if (!processing || polling.current) return;
    polling.current = true;
    let tries = 0;
    const timer = setInterval(async () => {
      tries++;
      try {
        const { images: fresh } = await adminFetch<{ images: ProductImageRow[] }>(`/products/${productId}/images`);
        setImages(fresh);
        if (!fresh.some((i) => i.status === "processing") || tries > 60) {
          clearInterval(timer);
          polling.current = false;
        }
      } catch {
        // Try again on the next tick.
      }
    }, 1500);
    return () => {
      clearInterval(timer);
      polling.current = false;
    };
  }, [processing, productId]);

  async function upload(files: File[]) {
    if (!files.length) return;
    const room = PRODUCT_MAX_IMAGES - images.length;
    if (room <= 0) return setError(`A product can have up to ${PRODUCT_MAX_IMAGES} photos. Delete one first.`);
    setError(null);
    const batch = files.slice(0, Math.min(room, UPLOAD_MAX_FILES));
    setUploading(batch.length);
    try {
      const prepared = await Promise.all(
        batch.map(async (f) => {
          const variants = await prepareUploadImageVariants(f, IMAGE_SIZES.product, { maxWidth: 1024 });
          const primary = variants.at(-1)?.file ?? (await prepareUploadImage(f, { maxWidth: 1024 }));
          return { primary, variants };
        }),
      );
      const body = new FormData();
      prepared.forEach((item, index) => {
        body.append("files", item.primary);
        for (const v of item.variants) body.append(`variant_${index}_${v.width}`, v.file);
      });
      const res = await adminFetch<{ images: ProductImageRow[] }>(`/products/${productId}/images`, { body });
      setImages(res.images);
      if (files.length > batch.length) setError(`Only ${batch.length} photo(s) were added. A product can have up to ${PRODUCT_MAX_IMAGES}.`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(0);
    }
  }

  async function reorder(order: string[]) {
    const before = images;
    const next = order.map((id) => images.find((i) => String(i.id) === id)!).filter(Boolean);
    setImages(next);
    try {
      const res = await adminFetch<{ images: ProductImageRow[] }>(`/products/${productId}/images/order`, {
        method: "PATCH",
        json: { ids: next.map((i) => i.id) },
      });
      setImages(res.images);
    } catch (e) {
      setImages(before);
      toast.error((e as Error).message);
    }
  }

  const rejected = (reason: FileReject) =>
    setError(reason === "size" ? "Each photo must be under 15 MB." : "Choose JPG, PNG, WebP or AVIF photos.");

  const label = (i: ProductImageRow) => `Photo ${images.indexOf(i) + 1}${images.indexOf(i) === 0 ? " (main)" : ""}`;

  return (
    <Card role="region" aria-labelledby="photos-title">
      <CardHeader>
        <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">02 / Media</p>
        <CardTitle>
          <h2 id="photos-title">Product photos</h2>
        </CardTitle>
        <CardDescription>The first photo is the main one · 4:5 portrait recommended · auto-converted to WebP.</CardDescription>
        <CardAction>
          <Badge variant="secondary">
            {images.length} / {PRODUCT_MAX_IMAGES}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent>
      {images.length > 1 ? (
        <p id="photos-help" className="text-sm text-muted-foreground">
          Drag a photo by its handle to change the order. With a keyboard: focus a handle, press Space, use the arrow keys, then press Space again.
        </p>
      ) : null}

      {images.length ? (
        <SortableGrid
          keys={images.map((i) => String(i.id))}
          onReorder={(order) => void reorder(order)}
          itemLabel={(key) => {
            const img = images.find((i) => String(i.id) === key);
            return img ? label(img) : key;
          }}
          aria-label="Product photos"
          aria-describedby={images.length > 1 ? "photos-help" : undefined}
          className="mt-3"
          itemClassName="aspect-[4/5] overflow-hidden rounded-lg bg-surface-mid"
        >
          {(key, index) => {
            const img = images.find((i) => String(i.id) === key);
            if (!img) return null;
            return (
              <>
                {img.status === "ready" && img.src ? (
                  <img src={img.src} srcSet={img.srcSet ?? undefined} sizes="(min-width: 1024px) 220px, (min-width: 640px) 30vw, 45vw" alt={`${productName}, photo ${index + 1}`} width={img.width ?? 640} height={img.height ?? 800} loading="lazy" className="size-full object-cover" draggable={false} />
                ) : img.status === "failed" ? (
                  <div className="flex size-full flex-col items-center justify-center gap-2 p-3 text-center text-sm text-destructive">
                    <TriangleAlert aria-hidden className="size-5" />
                    This file couldn't be read. Delete it and try another photo.
                  </div>
                ) : (
                  <div className="flex size-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
                    <LoaderCircle aria-hidden className="size-5 animate-spin motion-reduce:animate-none" />
                    Preparing…
                  </div>
                )}
                {index === 0 ? <Badge className="absolute start-2 bottom-2">Main</Badge> : null}
                <SortableHandle aria-label={`Move ${label(img)}`} className="absolute start-1.5 top-1.5">
                  <GripVertical aria-hidden className="size-5" />
                </SortableHandle>
                <div className="absolute end-1.5 top-1.5">
                  <ConfirmDialog
                    trigger={
                      <Button variant="outline" size="icon" aria-label={`Delete ${label(img)}`} className="size-11 bg-background/90 shadow-sm backdrop-blur-sm lg:size-11">
                        <Trash2 aria-hidden />
                      </Button>
                    }
                    title="Delete this photo?"
                    description="It's removed from the product straight away."
                    confirmLabel="Delete photo"
                    pendingLabel="Deleting…"
                    danger
                    onConfirm={async () => {
                      await adminFetch(`/product-images/${img.id}`, { method: "DELETE" });
                      setImages((list) => list.filter((i) => i.id !== img.id));
                    }}
                  />
                </div>
              </>
            );
          }}
        </SortableGrid>
      ) : null}

      <FileDropArea
        accept={UPLOAD_TYPES}
        maxSize={UPLOAD_MAX_BYTES}
        disabled={uploading > 0}
        onFiles={(files) => void upload(files)}
        onReject={rejected}
        className="mt-4"
      >
        <span className="flex size-10 items-center justify-center rounded-lg bg-muted"><ImagePlus aria-hidden className="size-5 text-muted-foreground" /></span>
        <p className="text-sm font-medium">{uploading ? `Uploading ${uploading} photo(s)…` : "Drop photos here, or"}</p>
        <FilePickerButton
          multiple
          variant="default"
          accept={UPLOAD_TYPES}
          maxSize={UPLOAD_MAX_BYTES}
          disabled={uploading > 0}
          onFiles={(files) => void upload(files)}
          onReject={rejected}
        >
          {images.length ? "Add more photos" : "Choose photos"}
        </FilePickerButton>
        <p className="text-xs text-muted-foreground">JPG, PNG, WebP or AVIF, up to 15 MB each.</p>
      </FileDropArea>
      {error ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      </CardContent>
    </Card>
  );
}
