// AI に見せる、描いた項目（read_page に添える drawnProps）: 形が描くのに使うほかのページ（drawsFrom）に合わせて、データと違って描いた項目。
// 形の定義の aiDrawnProps が、ビューと同じ計算で、データと違う項目だけを答える（チャートなら、表に合わせて外した・選んだ軸）。書かない形は添えない。
// ページの items（どの深さの子の形も）と slide の形の、置いた順に

import type { CoreCatalog } from "../../../core/core-catalog"
import type { ShapeData } from "../../../core/def/item"
import { type ItemPage, walkShapes } from "../../../core/placed"
import { type PageLook, type UsedPages, usedPagesOf } from "../../../core/used-pages"
import { slideAsItems } from "../place/on-page"

// 形 1 つの、描いた項目（データと違う物だけ）
export interface AiDrawnProps {
  id: string
  props: Readonly<Record<string, unknown>>
}

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    // 置いた物 item を描くときに、データと違って描いた項目（ビューと同じ計算。used は形が描くのに使うほかのページ。違わなければ undefined）
    aiDrawnProps?(item: D, used: UsedPages): Readonly<Record<string, unknown>> | undefined
  }
}

// ページ page の形の、描いた項目（look はほかのページを引く口。答える形が無ければ空）
export function aiDrawnPropsOfPage(catalog: CoreCatalog, page: ItemPage, look: PageLook): AiDrawnProps[] {
  const shapes = [...walkShapes(page), ...walkShapes(slideAsItems(page))]
  return shapes.flatMap(({ shape }) => {
    const def = catalog.items.get(shape.item) as { aiDrawnProps?: (item: ShapeData, used: UsedPages) => unknown }
    const props = def?.aiDrawnProps?.(shape, usedPagesOf(catalog, shape, look)) as AiDrawnProps["props"] | undefined
    return props === undefined ? [] : [{ id: shape.id, props }]
  })
}
