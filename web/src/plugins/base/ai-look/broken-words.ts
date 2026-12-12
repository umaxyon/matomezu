// AI に見せる、語の途中で折り返した所（read_page に添える brokenWords）: 字は全部出ているが、幅で折った所が語の途中（「ブラ／ウザ」）。
// ページのタイプのプレゼンテーションの aiBrokenWords が決める（無ければ添えない）。置いたアイテムで描くプレゼンテーション（紙など）は itemAiBrokenWords を使う。
// 形の定義（shownLinesOf）とつなぐものの定義（drawnPathsOf の shownLines）は、描いた行（検索単位の名前ごと）だけを答え、語の途中かは base が 1 か所で見分ける（text/word-break.ts）。
// … で出さなくなった行との境は入れない（その分は truncated が受け持つ）。直し方は 1 つに決まらないので、直すアクションは添えない
import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import type { ShapeData } from "../../../core/def/item"
import type { Size } from "../../../core/geom"
import { byConnector, type ItemPage, slideOf, walkShapes } from "../../../core/placed"
import { drawnOf } from "../place/clashes"
import { NO_SHAPE_DEF, NO_SIZE, placedSize, shapeDefOf } from "../place/placed"
import { innerOf, slideScaleOf } from "../place/slide-scale"
import { brokenWordsIn, type ShownLines } from "../text/word-break"

export type { ShownLines }

// AI に見せる、語の途中で折り返した所 1 つ: 物の id とその中の所（検索単位の名前）と、折った行の終わりの語の字 before と次の行の頭の字 after
export interface AiBrokenWord {
  id: string
  part: string
  before: string
  after: string
}

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    // 大きさ size で描いた形 item の、字を折り返して描く所ごとの描いた行（ビューと同じ計算で）
    shownLinesOf?(item: D, size: Size): readonly ShownLines[]
  }
  interface PresentationExtras {
    // ページ page の、語の途中で折り返した所（無ければ添えない）
    aiBrokenWords?(catalog: CoreCatalog, page: ItemPage): readonly AiBrokenWord[]
  }
}

// 語の途中で折り返した所を答えない（ページのタイプのプレゼンテーションが aiBrokenWords を持たない）
export const NO_AI_BROKEN_WORDS = "none"

// ページ page の、語の途中で折り返した所（ページのタイプのプレゼンテーションが aiBrokenWords を持たなければ NO_AI_BROKEN_WORDS）
export function aiBrokenWordsOfPage(
  catalog: CoreCatalog,
  page: ItemPage,
): readonly AiBrokenWord[] | typeof NO_AI_BROKEN_WORDS {
  const aiBrokenWords = catalog.presentations.get(pageType(catalog, page.type).presentation)?.aiBrokenWords
  return aiBrokenWords ? aiBrokenWords(catalog, page) : NO_AI_BROKEN_WORDS
}

// 物 id の描いた行 shown の、語の途中で折り返した所（物の中の所の順に、上から）
export function brokenWordsOf(id: string, shown: readonly ShownLines[]): AiBrokenWord[] {
  return shown.flatMap(({ part, lines }) => brokenWordsIn(lines).map(b => ({ id, part, ...b })))
}

// 置いたアイテムの、語の途中で折り返した所（どの深さの形も置いた順に、そのあとつなぐものを置いた順に）。
// 形の描く大きさは placedSize、つなぐものの描いた行は定義の drawnPathsOf（重なりと同じ。つなぐものが無いページでは道筋を測らない）
export function itemAiBrokenWords(catalog: CoreCatalog, page: ItemPage): AiBrokenWord[] {
  const shapes = walkShapes(page).flatMap(({ shape }) => {
    const def = shapeDefOf(catalog, shape.item)
    const size = placedSize(catalog, shape)
    if (def === NO_SHAPE_DEF || !def.shownLinesOf || size === NO_SIZE) return []
    return brokenWordsOf(shape.id, def.shownLinesOf(shape, size))
  })
  if (byConnector(catalog, page).length === 0) return shapes
  return [...shapes, ...drawnOf(catalog, page).paths.flatMap(p => brokenWordsOf(p.id, p.shownLines))]
}

// ページの slide の形の、語の途中で折り返した所（重ねの順に。拡大率を持つ形は、中身を描く大きさの形 innerOf と slideScaleOf の大きさで）
export function slideAiBrokenWords(catalog: CoreCatalog, page: ItemPage): AiBrokenWord[] {
  return slideOf(page).flatMap(shape => {
    const def = shapeDefOf(catalog, shape.item)
    const sized = slideScaleOf(catalog, shape)
    if (def === NO_SHAPE_DEF || !def.shownLinesOf || sized === NO_SIZE) return []
    return brokenWordsOf(shape.id, def.shownLinesOf(innerOf(shape) as ShapeData, sized.drawn))
  })
}
