// ページのタイプが選んだアイテム

import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import type { Page } from "../../../core/schema/book"

// タイプのページで使えるアイテム（タイプの候補。データに置ける・引けるのはこの中だけ）
export function allowedItems(catalog: CoreCatalog, page: Pick<Page, "type">): readonly string[] {
  return pageType(catalog, page.type).items.allowed
}

// ページのタイプ type が item を置けないときの断りの文（英語）。置けるアイテムは actions のページのタイプの全文にあるので、並べずにそこを指す。
// on: "slide" はページの slide（形だけの並び）に置けないとき
export function itemNotAllowedText(type: string, item: string, on: "items" | "slide" = "items"): string {
  return on === "slide"
    ? `page type ${type} does not allow ${item} on its slide (the items it allows there are slide.items of the page type: actions ids ["${type}"])`
    : `page type ${type} does not allow item ${item} (the items it allows are items of the page type: actions ids ["${type}"])`
}
