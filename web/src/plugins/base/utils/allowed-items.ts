// ページのタイプが選んだアイテム

import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import type { Page } from "../../../core/schema/book"

// タイプのページで使えるアイテム（タイプの候補。データに置ける・引けるのはこの中だけ）
export function allowedItems(catalog: CoreCatalog, page: Pick<Page, "type">): readonly string[] {
  return pageType(catalog, page.type).items.allowed
}
