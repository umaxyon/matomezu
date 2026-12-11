// AI に見せるページの形（read_page と、ページの写しを持つレコードの全文で同じにする）: 背景を持つタイプのページの slide（背景の形）は、図形の情報を見せず、
// 背景があることと、背景の形の数と、背景の形が持つ名前（形の定義の labelOf（label/index.ts）。文字枠なら書いた文字。重ねの順）だけを background に入れる。背景を持たないタイプと、背景の無いページはそのまま。
// 背景の形は、図形の情報も含めて MCP 公開ツール read_background で読む（pageBackgroundShownToAi）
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
  return { ...rest, background: { shapes: slide.length, texts: slideTexts(catalog, slide) } }
}

// 背景を持たないタイプのページか、読めないページ（pageBackgroundShownToAi）
export const NO_PAGE_BACKGROUND = "none"

// AI に見せるページの背景: ページの id・タイプ・題・紙と、背景の形の並び（slide。図形の情報も）
export interface PageBackground {
  id: string
  type: string
  title?: string
  paper?: string
  orientation?: string
  slide: { id: string; item: string }[]
}

// AI に見せるページの背景（read_background でページを指したとき）。背景の形が無ければ slide は空の並び。背景を持たないタイプのページと、読めないページは NO_PAGE_BACKGROUND
export function pageBackgroundShownToAi(
  catalog: CoreCatalog,
  page: unknown,
): PageBackground | typeof NO_PAGE_BACKGROUND {
  if (typeof page !== "object" || page === null) return NO_PAGE_BACKGROUND
  const body = page as { type?: unknown }
  const type = typeof body.type === "string" ? catalog.pageTypes.get(body.type) : undefined
  if (!type || !slideIsBackground(type)) return NO_PAGE_BACKGROUND
  const read = readablePage(catalog, page, true) as Record<string, unknown> | undefined
  if (!read) return NO_PAGE_BACKGROUND
  const { id, title, paper, orientation, slide } = read as Omit<PageBackground, "type" | "slide"> & { slide?: unknown }
  return { id, type: body.type as string, title, paper, orientation, slide: Array.isArray(slide) ? slide : [] }
}

// ページ page の背景の形が持つ名前（重ねの順。背景を持たないタイプのページと、読めないページは空の並び）。AI が背景の文字を変えたかを見るのに使う
export function pageBackgroundTextsOf(catalog: CoreCatalog, page: unknown): string[] {
  const shown = pageBackgroundShownToAi(catalog, page)
  return shown === NO_PAGE_BACKGROUND ? [] : slideTexts(catalog, shown.slide)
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
