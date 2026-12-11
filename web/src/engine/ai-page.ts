// AI に見せるページの計算（MCP 公開ツールの read_page・read_book）: 形の描いた位置と大きさ・背景を名前だけにしたページ・ページの目次・id で探した物。
// 台帳アセンブルの結果（Assembled）は、呼ぶたびに引数で受ける

import { readablePage, restoreBooks } from "../core/book-read"
import { rowsLibraryOf } from "../core/folders-tree"
import { binderBackgroundShownToAi, pageShownToAi } from "../core/page-for-ai"
import { findShape, type ItemPage, NO_ITEM, pageItemsOf, walkShapes } from "../core/placed"
import { restoreSettings, userSetting } from "../core/settings"
import {
  type AiDrawn,
  aiColorsOfPage,
  aiColorsWithin,
  aiDrawnOfPage,
  aiDrawnPropsOfPage,
  aiOverlapsOfPage,
  aiPlacedOf,
  aiPlacedOfPage,
  aiTruncatedOfPage,
  fieldItemOf,
  NO_AI_COLORS,
  NO_AI_DRAWN,
  NO_AI_OVERLAPS,
  NO_AI_PLACED,
  NO_AI_TRUNCATED,
  withFieldsOutlined,
} from "../plugins/base"
import type { Assembled } from "../store/plugin"
import { hostPageLook, hostSourceOrEmpty } from "./records"

// engine.ts の matomezuAiPlaced の中身
export function placedForAi(of: Assembled, book: string): string {
  const catalog = of.catalog.core
  const [read] = restoreBooks(catalog, [JSON.parse(book)])
  if (!read) return JSON.stringify(null)
  // プレゼンテーションが答えないページは載せない
  const placed = Object.entries(aiPlacedOf(catalog, read)).filter(([, p]) => p !== NO_AI_PLACED)
  return JSON.stringify(Object.fromEntries(placed))
}

// engine.ts の matomezuAiPageLook の中身: read_page の答えに足す、ページ 1 枚の描いた位置と大きさ（placed）・文字が全部は出ない物（truncated）・重なった物（overlaps）・描いた色（colors）・データと違って描いた項目（drawnProps）。
// settings は利用者の設定（JSON。空の文字なら既定）で、文字の色の上書きを読む。within は物を指したときの id の並び（JSON。空の文字ならページの全部）。
// 重なった物は、指した物と、指した物にかぶる物のどちらかが指した物なら残す
// 読めないページか、プレゼンテーションが答えないときは、その物を添えない（どれも答えなければ空のオブジェクト）
export function pageLookForAi(of: Assembled, page: string, settings: string, within: string): string {
  const catalog = of.catalog.core
  const read = readablePage(catalog, JSON.parse(page), true) as ItemPage | undefined
  if (!read) return JSON.stringify({})
  const ids = within === "" ? undefined : new Set(JSON.parse(within) as string[])
  const keep = (id: string) => ids === undefined || ids.has(id)
  const restored = restoreSettings(settings === "" ? {} : JSON.parse(settings))
  const placed = aiPlacedOfPage(catalog, read)
  const truncated = aiTruncatedOfPage(catalog, read)
  const overlaps = aiOverlapsOfPage(catalog, read)
  const look = hostPageLook(catalog)
  const colors = aiColorsOfPage(catalog, read, id => userSetting(catalog, restored, id), look)
  const drawnProps = aiDrawnPropsOfPage(catalog, read, look).filter(d => keep(d.id))
  return JSON.stringify({
    ...(placed === NO_AI_PLACED ? {} : { placed: placed.filter(p => keep(p.id)) }),
    ...(truncated === NO_AI_TRUNCATED ? {} : { truncated: truncated.filter(t => keep(t.id)) }),
    ...(overlaps === NO_AI_OVERLAPS ? {} : { overlaps: overlaps.filter(o => keep(o.id) || keep(o.over)) }),
    ...(colors === NO_AI_COLORS ? {} : { colors: ids === undefined ? colors : aiColorsWithin(read, colors, keep) }),
    ...(drawnProps.length === 0 ? {} : { drawnProps }),
  })
}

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

// engine.ts の matomezuAiBinderBackground の中身: AI に見せるバインダ背景のページ（core の binderBackgroundShownToAi。読めなければ null）
export const binderBackgroundForAi = (of: Assembled, page: string): string =>
  JSON.stringify(binderBackgroundShownToAi(of.catalog.core, JSON.parse(page)))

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
