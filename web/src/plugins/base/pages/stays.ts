// 消せないページ: タイプの定義に stays を書いたタイプのページは、入っているブックから消せず、ほかへ動かせない（認可ステップ page-stays）。
// 中身をブックの在るバックヤードとレコードから描くページ（リリースノートなど）を、無くさないため。ブックごと消すのは止めない
import { pagesOf } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { BookMeta } from "../../../core/schema/book"
import { kit } from "../kit"

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // そのタイプのページを、入っているブックから消させず、ほかへ動かさせない
    stays?: true
  }
}

// ページのタイプ type が、入っているブックに残るか
export const pageStays = (catalog: Pick<CoreCatalog, "pageTypes">, type: string): boolean =>
  catalog.pageTypes.get(type)?.stays === true

// ブック book の、消せないタイプのページの id
const stayingIn = (catalog: Pick<CoreCatalog, "pageTypes">, book: BookMeta): readonly string[] =>
  pagesOf(book)
    .filter(p => pageStays(catalog, p.type))
    .map(p => p.id)

export const PAGE_STAYS = kit.definePermission({
  id: "page-stays",
  title: "The page stays",
  aiDescription: "a page of this type cannot be removed or moved out of its book (the whole book can be removed)",
  denies: () => false,
  keeps: (c, input) => {
    if (c.kind !== "folder" || c.before === undefined || c.after === undefined) return true
    const after = new Set(pagesOf(c.after).map(p => p.id))
    return stayingIn(input.catalog, c.before).every(id => after.has(id))
  },
})
