// AI に見せるページの計算（MCP 公開ツールの read_page・read_book）: 形の描いた位置と大きさ・背景を名前だけにしたページ・ページの目次・id で探した物。
// 台帳アセンブルの結果（Assembled）は、呼ぶたびに引数で受ける

import { readablePage, restoreBooks } from "../core/book-read"
import { rowsLibraryOf } from "../core/folders-tree"
import { findShape, type ItemPage, NO_ITEM, pageItemsOf, walkShapes } from "../core/placed"
import { restoreSettings, userSetting } from "../core/settings"
import {
  type AiDrawn,
  aiBrokenWordsOfPage,
  aiColorsOfPage,
  aiColorsWithin,
  aiDrawnOfPage,
  aiDrawnPropsOfPage,
  aiOverlapsOfPage,
  aiPlacedOf,
  aiPlacedOfPage,
  aiTruncatedOfPage,
  binderBackgroundShownToAi,
  fieldItemOf,
  NO_AI_BROKEN_WORDS,
  NO_AI_COLORS,
  NO_AI_DRAWN,
  NO_AI_OVERLAPS,
  NO_AI_PLACED,
  NO_AI_TRUNCATED,
  NO_PAGE_BACKGROUND,
  type PageBackground,
  pageBackgroundShownToAi,
  pageShownToAi,
  slideAiBrokenWords,
  slideAiPlaced,
  slideAiTruncated,
  withFieldsOutlined,
} from "../plugins/base"
import type { Assembled } from "../store/plugin"
import { hostPageLook, hostSourceOrEmpty } from "./records"

// AI に読ませるページの部分: ページそのもの（read_page。バインダ背景のページも）か、ページの背景（read_background でページを指したとき。背景の形だけ）
export type PagePart = "page" | "background"

// ページ page（JSON）の背景（base の pageBackgroundShownToAi）。背景を持たないタイプのページと、読めないページは undefined
function backgroundOf(of: Assembled, page: string): (ItemPage & PageBackground) | undefined {
  const shown = pageBackgroundShownToAi(of.catalog.core, JSON.parse(page))
  return shown === NO_PAGE_BACKGROUND ? undefined : (shown as ItemPage & PageBackground)
}

// engine.ts の matomezuAiBackgroundIds の中身: ページ page の背景の形の id（重ねの順）。背景を持たないタイプのページと、読めないページは null
export function backgroundIdsForAi(of: Assembled, page: string): string {
  const background = backgroundOf(of, page)
  return JSON.stringify(background ? background.slide.map(s => s.id) : null)
}

// engine.ts の matomezuAiPlaced の中身
export function placedForAi(of: Assembled, book: string): string {
  const catalog = of.catalog.core
  const [read] = restoreBooks(catalog, [JSON.parse(book)])
  if (!read) return JSON.stringify(null)
  // プレゼンテーションが答えないページは載せない
  const placed = Object.entries(aiPlacedOf(catalog, read)).filter(([, p]) => p !== NO_AI_PLACED)
  return JSON.stringify(Object.fromEntries(placed))
}

// engine.ts の matomezuAiPageLook の中身: read_page の答えに足す、ページ 1 枚の描いた位置と大きさ（placed）・文字が全部は出ない物（truncated）・語の途中で折り返した所（brokenWords）・重なった物（overlaps）・描いた色（colors）・データと違って描いた項目（drawnProps）。
// settings は利用者の設定（JSON。空の文字なら既定）で、文字の色の上書きを読む。within は物を指したときの id の並び（JSON。空の文字ならページの全部）。
// 重なった物は、指した物と、指した物にかぶる物のどちらかが指した物なら残す
// 読めないページか、プレゼンテーションが答えないときは、その物を添えない（どれも答えなければ空のオブジェクト）。
// part が背景なら、背景の形の描いた位置と大きさ（slide の座標のまま）と、文字が全部は出ない物と、語の途中で折り返した所だけ（スライドのページと同じ）
export function pageLookForAi(of: Assembled, page: string, settings: string, within: string, part: PagePart): string {
  const catalog = of.catalog.core
  const ids = within === "" ? undefined : new Set(JSON.parse(within) as string[])
  const keep = (id: string) => ids === undefined || ids.has(id)
  if (part === "background") {
    const background = backgroundOf(of, page)
    if (!background) return JSON.stringify({})
    return JSON.stringify({
      placed: slideAiPlaced(catalog, background).filter(p => keep(p.id)),
      truncated: slideAiTruncated(catalog, background).filter(t => keep(t.id)),
      brokenWords: slideAiBrokenWords(catalog, background).filter(b => keep(b.id)),
    })
  }
  const read = readablePage(catalog, JSON.parse(page), true) as ItemPage | undefined
  if (!read) return JSON.stringify({})
  const restored = restoreSettings(settings === "" ? {} : JSON.parse(settings))
  const placed = aiPlacedOfPage(catalog, read)
  const truncated = aiTruncatedOfPage(catalog, read)
  const brokenWords = aiBrokenWordsOfPage(catalog, read)
  const overlaps = aiOverlapsOfPage(catalog, read)
  const look = hostPageLook(catalog)
  const colors = aiColorsOfPage(catalog, read, id => userSetting(catalog, restored, id), look)
  const drawnProps = aiDrawnPropsOfPage(catalog, read, look).filter(d => keep(d.id))
  return JSON.stringify({
    ...(placed === NO_AI_PLACED ? {} : { placed: placed.filter(p => keep(p.id)) }),
    ...(truncated === NO_AI_TRUNCATED ? {} : { truncated: truncated.filter(t => keep(t.id)) }),
    ...(brokenWords === NO_AI_BROKEN_WORDS ? {} : { brokenWords: brokenWords.filter(b => keep(b.id)) }),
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
  return aiDrawnOfPage(of.catalog.core, hostSourceOrEmpty(), folders, at.book, page, new Date())
}

// engine.ts の matomezuAiPage の中身: 背景を名前だけにし、ビューが描く物があれば drawn に置いたページ。
// part が背景なら、背景の形だけのページ（背景を持たないタイプのページと、読めないページは null）
export function pageForAi(of: Assembled, page: string, at: PageWhere, part: PagePart): string {
  if (part === "background") return JSON.stringify(backgroundOf(of, page) ?? null)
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

// engine.ts の matomezuAiPageOutline の中身: AI に見せるページ（pageForAi。背景は名前だけ）の items と slide（形だけの並び）を、物ごとの id・item・size（JSON にしたときの文字数）にし、ビューが描く物があれば drawn にその目次を置き、タイプが名乗ったフィールド（aiFieldsOutline）をその目次にした物。ほかの項目はそのまま。
// part が背景なら、背景の形だけのページの slide を目次にした物（背景を持たないタイプのページと、読めないページは null）
export function pageOutlineForAi(of: Assembled, page: string, at: PageWhere, part: PagePart): string {
  if (part === "background") {
    const background = backgroundOf(of, page)
    return JSON.stringify(background ? { ...background, slide: outlineOf(background.slide) } : null)
  }
  const shown = withoutSlide(of, page)
  const body = JSON.parse(shown) as ItemPage
  const drawn = drawnAt(of, body, at)
  const fields = withFieldsOutlined(of.catalog.core, body as ItemPage & Record<string, unknown>)
  const outlined = {
    ...fields,
    ...("items" in body ? { items: outlineOf(pageItemsOf(body)) } : {}),
    ...(Array.isArray(body.slide) ? { slide: outlineOf(body.slide) } : {}),
  }
  const same = !("items" in body) && !Array.isArray(body.slide) && fields === body
  if (drawn !== NO_AI_DRAWN) return JSON.stringify({ ...outlined, drawn: drawn.outline })
  return same ? shown : JSON.stringify(outlined)
}

// 物の並び list の目次: 物ごとの id・item・size（JSON にしたときの文字数）
const outlineOf = (list: readonly { id: string; item: string }[]) =>
  list.map(i => ({ id: i.id, item: i.item, size: [...JSON.stringify(i)].length }))

// engine.ts の matomezuAiItem の中身: ページの中の物か、slide（形だけの並び）の形か、ビューが描く物の 1 つ（drawn の items）か、目次で見せるフィールドの中の 1 つ（aiFieldsOutline）。
// part が背景なら、背景の形だけから探す（背景を持たないタイプのページと、読めないページは null）
export function itemForAi(of: Assembled, page: string, id: string, at: PageWhere, part: PagePart): string {
  if (part === "background") {
    const shape = backgroundOf(of, page)?.slide.find(s => s.id === id)
    return JSON.stringify(shape ? { item: shape, ids: [id] } : null)
  }
  const body = JSON.parse(page) as ItemPage
  const drawn = drawnAt(of, body, at)
  const one =
    (drawn === NO_AI_DRAWN ? undefined : drawn.items.get(id)) ??
    fieldItemOf(of.catalog.core, body as ItemPage & Record<string, unknown>, id)
  if (one !== undefined) return JSON.stringify({ item: one, ids: [id] })
  const found = findShape(body, id)
  const shape = found === NO_ITEM ? undefined : found.shape
  // slide の形は、本体の slide だけから探す（背景の形は read_background で読む）
  const onSlide = () => (JSON.parse(withoutSlide(of, page)) as ItemPage).slide?.find(s => s.id === id)
  const item = shape ?? pageItemsOf(body).find(i => i.id === id) ?? onSlide()
  if (!item) return JSON.stringify(null)
  const ids = shape ? walkShapes({ ...body, items: [shape] }).map(s => s.shape.id) : [id]
  return JSON.stringify({ item, ids })
}
