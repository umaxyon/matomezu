// 形が描くのに使うほかのページ（ShapeItemDef の drawsFrom）を、形の定義のメソッドに渡す読み口。
// 答えるのは、その形の drawsFrom が答えたページだけ（ほかの id は NO_PAGE）。形の定義のメソッドは、ほかのページをこれからだけ読む。
// 下の読み口 look は、画面は store が持つページ（core/held.ts が drawsFrom の先も持たせる）、ホストのエンジンは常駐の読み口

import { NO_PAGE } from "./book"
import type { CoreCatalog } from "./core-catalog"
import type { ShapeData } from "./def/item"
import type { Page } from "./schema/page"

// ページ id の中身を引く口（無い・読めないなら NO_PAGE）
export type PageLook = (id: string) => Page | typeof NO_PAGE

// 形 1 つが読めるほかのページ
export interface UsedPages {
  page(id: string): Page | typeof NO_PAGE
}

// どのページも読めない読み口（下の読み口が無い所。drawsFrom の先が無い物として描く）
export const NO_PAGE_LOOK: PageLook = () => NO_PAGE

// 置いた形 shape が描くのに使うページの id（その定義の drawsFrom が答えた物）
export function usedPageIds(catalog: CoreCatalog, shape: ShapeData): ReadonlySet<string> {
  const def = catalog.items.get(shape.item)
  return new Set(def?.kind === "shape" ? (def.drawsFrom?.(shape as never) ?? []) : [])
}

// 置いた形 shape が読めるほかのページ: その定義の drawsFrom が答えた id だけを、下の読み口 look から引く
export function usedPagesOf(catalog: CoreCatalog, shape: ShapeData, look: PageLook): UsedPages {
  const allowed = usedPageIds(catalog, shape)
  return { page: id => (allowed.has(id) ? look(id) : NO_PAGE) }
}
