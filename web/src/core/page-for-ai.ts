// AI に見せるページの形（read_page と、ページの写しを持つレコードの全文で同じにする）: 背景を持つタイプのページの slide（背景の形）は、図形の情報を見せず、
// 背景があることと、背景の形が持つ名前（形の定義の labelOf。文字枠なら書いた文字。重ねの順）だけを background に入れる。背景を持たないタイプと、背景の無いページはそのまま
import { readablePage } from "./book-read"
import type { CoreCatalog } from "./core-catalog"
import { slideIsBackground } from "./def/page-type"

export function pageShownToAi(catalog: CoreCatalog, page: unknown): unknown {
  if (typeof page !== "object" || page === null) return page
  const body = page as { type?: unknown; slide?: { id: string; item: string }[] }
  const type = typeof body.type === "string" ? catalog.pageTypes.get(body.type) : undefined
  if (!type || !Array.isArray(body.slide) || body.slide.length === 0 || !slideIsBackground(type)) return page
  if (!readablePage(catalog, body, true)) return page
  const { slide, ...rest } = body
  const texts = slide.flatMap(s => {
    const def = catalog.items.get(s.item)
    const text = def?.kind === "shape" ? def.labelOf?.(s as never, s.id) : undefined
    return text ? [text] : []
  })
  return { ...rest, background: { texts } }
}
