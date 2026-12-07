// AI に見せるページの計算（MCP 公開ツールの read_page・read_book）: 形の描いた位置と大きさ・背景を名前だけにしたページ・ページの目次・id で探した物。
// 台帳アセンブルの結果（Assembled）は、呼ぶたびに引数で受ける

import { readablePage, restoreBooks } from "../core/book-read"
import { rowsLibraryOf } from "../core/folders-tree"
import { pageShownToAi } from "../core/page-for-ai"
import { findShape, type ItemPage, NO_ITEM, pageItemsOf, walkShapes } from "../core/placed"
import {
  type AiDrawn,
  type AiPlaced,
  aiDrawnOfPage,
  aiPlacedOf,
  aiPlacedOfPage,
  fieldItemOf,
  NO_AI_DRAWN,
  NO_AI_PLACED,
  withFieldsOutlined,
} from "../plugins/base"
import type { Assembled } from "../store/plugin"
import { hostSourceOrEmpty } from "./records"

// engine.ts の matomezuAiPlaced の中身
export function placedForAi(of: Assembled, book: string): string {
  const catalog = of.catalog.core
  const [read] = restoreBooks(catalog, [JSON.parse(book)])
  if (!read) return JSON.stringify(null)
  const placed = Object.entries(aiPlacedOf(catalog, read)).map(([id, p]) => [id, forGo(p)])
  return JSON.stringify(Object.fromEntries(placed))
}

// engine.ts の matomezuAiPagePlaced の中身
export function pagePlacedForAi(of: Assembled, page: string): string {
  const catalog = of.catalog.core
  const read = readablePage(catalog, JSON.parse(page), true)
  return JSON.stringify(read ? forGo(aiPlacedOfPage(catalog, read as ItemPage)) : null)
}

// ホストへ渡す形: 答えないページは null
const forGo = (placed: readonly AiPlaced[] | typeof NO_AI_PLACED) => (placed === NO_AI_PLACED ? null : placed)

// ページの在る所: ページを持つブックの id（ブックの外のページなら空）と、そのブックが直に在るバックヤードの行（JSON の並び。無ければ空）。ビューが描く物（drawn）を引くのに使う
export interface PageWhere {
  book: string
  backyards: string
}

// 在る所 at のページ body の、ビューが描く物（base の aiDrawnOfPage。答えなければ NO_AI_DRAWN）。レコードは常駐の読み口から読む
function drawnAt(of: Assembled, body: { id?: unknown; type?: unknown }, at: PageWhere): AiDrawn | typeof NO_AI_DRAWN {
  if (at.book === "" || typeof body.type !== "string" || typeof body.id !== "string") return NO_AI_DRAWN
  const { folders } = rowsLibraryOf(JSON.parse(at.backyards) as unknown[], {})
  const page = { ...(body as Record<string, unknown>), id: body.id, type: body.type }
  return aiDrawnOfPage(of.catalog.core, hostSourceOrEmpty(), folders, at.book, page)
}

// engine.ts の matomezuAiPage の中身: 背景を名前だけにし、ビューが描く物があれば drawn に置いたページ
export function pageForAi(of: Assembled, page: string, at: PageWhere): string {
  const shown = withoutSlide(of, page)
  const body = JSON.parse(shown) as { type?: unknown }
  const drawn = drawnAt(of, body, at)
  return drawn === NO_AI_DRAWN ? shown : JSON.stringify({ ...body, drawn: drawn.all })
}

// 背景を持つタイプのページの slide を、背景の形の名前だけにしたページ（core の pageShownToAi）
const withoutSlide = (of: Assembled, page: string): string => {
  const body: unknown = JSON.parse(page)
  const shown = pageShownToAi(of.catalog.core, body)
  return shown === body ? page : JSON.stringify(shown)
}

// engine.ts の matomezuAiPageOutline の中身: AI に見せるページ（pageForAi。背景は名前だけ）の items を、物ごとの id・item・size（JSON にしたときの文字数）にし、ビューが描く物があれば drawn にその目次を置き、タイプが名乗ったフィールド（aiFieldsOutline）をその目次にした物。ほかの項目はそのまま
export function pageOutlineForAi(of: Assembled, page: string, at: PageWhere): string {
  const shown = withoutSlide(of, page)
  const body = JSON.parse(shown) as ItemPage
  const drawn = drawnAt(of, body, at)
  const fields = withFieldsOutlined(of.catalog.core, body as ItemPage & Record<string, unknown>)
  const outlined =
    "items" in body
      ? {
          ...fields,
          items: pageItemsOf(body).map(i => ({ id: i.id, item: i.item, size: [...JSON.stringify(i)].length })),
        }
      : fields
  if (drawn !== NO_AI_DRAWN) return JSON.stringify({ ...outlined, drawn: drawn.outline })
  return outlined === body ? shown : JSON.stringify(outlined)
}

// engine.ts の matomezuAiItem の中身: ページの中の物か、ビューが描く物の 1 つ（drawn の items）か、目次で見せるフィールドの中の 1 つ（aiFieldsOutline）
export function itemForAi(of: Assembled, page: string, id: string, at: PageWhere): string {
  const body = JSON.parse(page) as ItemPage
  const drawn = drawnAt(of, body, at)
  const one =
    (drawn === NO_AI_DRAWN ? undefined : drawn.items.get(id)) ??
    fieldItemOf(of.catalog.core, body as ItemPage & Record<string, unknown>, id)
  if (one !== undefined) return JSON.stringify({ item: one, ids: [id] })
  const found = findShape(body, id)
  const shape = found === NO_ITEM ? undefined : found.shape
  const item = shape ?? pageItemsOf(body).find(i => i.id === id)
  if (!item) return JSON.stringify(null)
  const ids = shape ? walkShapes({ ...body, items: [shape] }).map(s => s.shape.id) : [id]
  return JSON.stringify({ item, ids })
}
