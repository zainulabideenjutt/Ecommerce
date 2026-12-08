import type { DB } from "@/server/db/client";
import { sizeGuideOptions } from "@/server/services/size-guides";
import { listAttributes, listBrands, listCategoryTree, listTags } from "@/server/services/taxonomy";
import type { EditorLookups } from "./product-editor";

export function editorLookups(db: DB): EditorLookups {
  return {
    categories: listCategoryTree(db),
    brands: listBrands(db).map((b) => ({ id: b.id, name: b.name })),
    sizeGuides: sizeGuideOptions(db),
    tags: listTags(db).map((t) => ({ id: t.id, name: t.name })),
    attributes: listAttributes(db),
  };
}
