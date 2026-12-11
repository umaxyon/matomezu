// AI に見せるページの形（read_page と、ページの写しを持つレコードの全文で同じにする）: 背景を持つタイプのページの slide（背景の形）は、図形の情報を見せず、
// 背景があることと、背景の形が持つ名前（形の定義の labelOf（label/index.ts）。文字枠なら書いた文字。重ねの順）だけを background に入れる。背景を持たないタイプと、背景の無いページはそのまま
import { readablePage } from "../../../core/book-read"
import type { CoreCatalog } from "../../../core/core-catalog"
import { slideIsBackground } from "../../../core/def/page-type"

export function pageShownToAi(catalog: CoreCatalog, page: unknown): unknown {
  if (typeof page !== "object" || page === null) return page
  const body = page as { type?: unknown; slide?: { id: string; item: string }[] }
  const type = typeof body.type === "string" ? catalog.pageTypes.get(body.type) : undefined
  if (!type || !Array.isArray(body.slide) || body.slide.length === 0 || !slideIsBackground(type)) return page
  if (!readablePage(catalog, body, true)) return page
  const { slide, ...rest } = body
  return { ...rest, background: { texts: slideTexts(catalog, slide) } }
}

// 形の並び slide の、形が持つ名前（形の定義の labelOf。文字枠なら書いた文字。重ねの順。名前の無い形は飛ばす）
function slideTexts(catalog: CoreCatalog, slide: readonly { id: string; item: string }[]): string[] {
  return slide.flatMap(s => {
    const def = catalog.items.get(s.item)
    const text = def?.kind === "shape" ? def.labelOf?.(s as never, s.id) : undefined
    return text ? [text] : []
  })
}

// AI に見せるバインダ背景のページ page（read_book のバインダの background）: id と、形の数と、形が持つ名前だけ（形の図形の情報は見せない）。読めないページは null
export function binderBackgroundShownToAi(
  catalog: CoreCatalog,
  page: unknown,
): { id: string; shapes: number; texts: string[] } | null {
  if (typeof page !== "object" || page === null) return null
  const read = readablePage(catalog, page, true) as { id: string; slide?: { id: string; item: string }[] } | undefined
  if (!read) return null
  const slide = Array.isArray(read.slide) ? read.slide : []
  return { id: read.id, shapes: slide.length, texts: slideTexts(catalog, slide) }
}
