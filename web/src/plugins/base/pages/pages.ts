// 次のページ（と、あとで変えるページ）に選べる紙と向きと、次のページの題名の案（可変ページにできるか・増やす向きの選び方は place/grow.ts）（ページを足す・消すのは土台の core/book.ts）

import { findPage, lineupOf, NO_BINDER, NO_PAGE, ownTitlesOf, pagesIn } from "../../../core/book"
import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import type { Declined } from "../../../core/def/action"
import type { ConnectorData } from "../../../core/def/item"
import type { NormalizedBy } from "../../../core/def/normalize-step"
import { ORIENTATIONS, type Orientation } from "../../../core/def/paper"
import type { Rect, Size } from "../../../core/geom"
import type { MessageKey, Params } from "../../../core/i18n/i18n"
import { idInText } from "../../../core/id-in-text"
import type { PaperChoice, PaperRule } from "../../../core/paper"
import { byConnector, type ItemPage, walkShapes } from "../../../core/placed"
import type { BookMeta, Page, StageLineup } from "../../../core/schema/book"
import { type SettingReader, settingsAt } from "../book-settings"
import { kit } from "../kit"
import { extentOf, growOf, NO_EXTENT, NO_GROW, paddedFor, pageArea, roomOf } from "../place/grow"
import { allRectsOf, portAreasOf } from "../place/placed"

// タイプ type のページの、紙の規定
const paperRule = (catalog: CoreCatalog, type: string): PaperRule => pageType(catalog, type).paper

// タイプ type のページに紙が効くか（ステージに紙を置くか、刷るか絵に描く。プレゼンテーションの drawn）
export function paperWorks(catalog: CoreCatalog, type: string): boolean {
  const presentation = catalog.presentations.get(pageType(catalog, type).presentation)
  return presentation?.paper !== false || presentation.drawn !== false
}

// 次のページに選べる紙と向き。バインダの中では、最初のページの紙と向きだけ
export interface PaperOptions {
  papers: readonly string[]
  orientations: readonly Orientation[]
}

// 規定 rule の下で、次のページに選べる紙と向き（mates は、紙と向きをそろえる相手のページ。いなければ規定から選ぶ）
export function choosablePapers(rule: PaperRule, mates: readonly Page[]): PaperOptions {
  const first = mates[0]
  if (!first) return { papers: rule.allowed, orientations: ORIENTATIONS }
  return { papers: [first.paper], orientations: [first.orientation] }
}

// 足すページを入れる所: ブックの並び（lineup）、今あるバインダ（その id）、これから作るバインダ（new-binder）
export type PaperPlace = "lineup" | "new-binder" | { binder: string }

// 紙と向きをそろえる相手: 同じバインダの中のページ（バインダの外のページと、これから作るバインダには、相手がいない）
function mates(book: Pick<BookMeta, "id" | "lineup">, place: PaperPlace): readonly Page[] {
  return typeof place === "string" ? [] : pagesIn(book, place.binder)
}

// ブック book の所 place に足す、タイプ type の次のページに選べる紙と向き
export function paperChoices(
  catalog: CoreCatalog,
  book: Pick<BookMeta, "id" | "lineup">,
  type: string,
  place: PaperPlace = "lineup",
): PaperOptions {
  return choosablePapers(paperRule(catalog, type), mates(book, place))
}

// タイプ type のページに、そろえる相手を見ずに選べる紙と向き（タイプの規定）
export const typePaperChoices = (catalog: CoreCatalog, type: string): PaperOptions =>
  choosablePapers(paperRule(catalog, type), [])

// ページ page の紙と向きを変えるときに選べるもの（そのページ自身は、そろえる相手にしない）
export function paperChoicesFor(catalog: CoreCatalog, book: StageLineup, page: Page): PaperOptions {
  const at = findPage(book, page.id)
  const binder = at === NO_PAGE ? NO_BINDER : at.binder
  return choosablePapers(
    paperRule(catalog, page.type),
    mates(book, binder !== NO_BINDER ? { binder: binder.id } : "lineup").filter(p => p.id !== page.id),
  )
}

// 紙に収まる（断る事が無い）
const FITS = "fits"

// アクションのあとのページ page を、増やす向きに合わせて整えたもの: 左・上へ増やすなら空きの印刷区画を持たせ、アクションの前のページ before では
// 増やしていたが増やさなくなった向きは空きを詰める（中身を印刷区画の単位でずらし、ページの shift に足す。作ったページなら before は NO_PAGE）。
// 紙・向き・可変ページかを変えたか、中身をずらしたページの形が、増やさない向きで紙からはみ出すなら、入らない物を挙げた断り（ノーマライズステップ variable-pages.ts が使う）。
// 線のはみ出しも数えるが、前の状態に戻す（by が restore）ときは数えない（線は紙の外へ出てもよく、出たページを広い紙にしたあとも戻せるように）
export function normalizedPage<P extends ItemPage>(
  catalog: CoreCatalog,
  before: ItemPage | typeof NO_PAGE,
  page: P,
  by: NormalizedBy = "edit",
): P | Declined {
  const was = before !== NO_PAGE ? growOf(catalog, before) : NO_GROW
  const padded = paddedFor(catalog, page, growOf(catalog, page), was)
  const papered =
    before !== NO_PAGE &&
    (before.paper !== page.paper || before.orientation !== page.orientation || before.grows !== page.grows)
  if (padded === page && !papered) return page
  const refused = by === "restore" ? shapesDeclined(catalog, padded) : drawnDeclined(catalog, padded)
  return refused === FITS ? padded : refused
}

// 選べるものに入るか
export function canChoose(options: PaperOptions, choice: PaperChoice): boolean {
  return options.papers.includes(choice.paper) && options.orientations.includes(choice.orientation)
}

// ブック book の所 place に足す、タイプ type の次のページの紙の既定（規定の既定を選べなければ、選べるものの最初）
export function defaultPaper(
  catalog: CoreCatalog,
  book: Pick<BookMeta, "id" | "lineup">,
  type: string,
  place: PaperPlace = "lineup",
): PaperChoice {
  const rule = paperRule(catalog, type)
  const { papers, orientations } = paperChoices(catalog, book, type, place)
  return {
    paper: papers.includes(rule.default) ? rule.default : (papers[0] ?? rule.default),
    orientation: orientations.includes(rule.orientation) ? rule.orientation : (orientations[0] ?? rule.orientation),
  }
}

// ページの題名の案（t は見た目の t()。今の言語で引く）: 番号 from から数えて、名前 taken と重ならない最初の番号
export function freePageTitle(
  t: (key: MessageKey, params?: Params) => string,
  taken: readonly string[],
  from = 1,
): string {
  for (let n = from; ; n++) {
    const title = t(kit.message("Page {n}"), { n })
    if (!taken.includes(title)) return title
  }
}

// 次のページの題名の案。同じブックかバインダの名前 taken（省けば、ブックの並び）の数の次から数える
export const nextPageTitle = (
  book: Pick<BookMeta, "id" | "lineup">,
  t: (key: MessageKey, params?: Params) => string,
  taken: readonly string[] = ownTitlesOf(lineupOf(book)),
): string => freePageTitle(t, taken, taken.length + 1)

// 断りの文に挙げる id の数の上限（残りは数で言う）
const NAMED_MAX = 10
const named = (ids: readonly string[]): string =>
  ids.slice(0, NAMED_MAX).join(", ") + (ids.length > NAMED_MAX ? ` and ${ids.length - NAMED_MAX} more` : "")

// 四角 r が、広さ size の中に収まるか
const inside = (r: Rect, size: Size): boolean => r.x >= 0 && r.y >= 0 && r.x + r.w <= size.w && r.y + r.h <= size.h

// ページ page の形が（線は見ない）、ページの広さに収まらない断り（収まれば FITS）。中の形は、親が収まるときだけ挙げる
function shapesDeclined(catalog: CoreCatalog, page: ItemPage): Declined | typeof FITS {
  const room = roomOf(catalog, page)
  const rects = allRectsOf(catalog, page)
  const out = new Set([...rects].filter(([, r]) => !inside(r, room)).map(([id]) => id))
  if (out.size === 0) return FITS
  const outer = walkShapes(page).filter(
    s => out.has(s.shape.id) && !(typeof s.parent === "string" && out.has(s.parent)),
  )
  return {
    declined: `these shapes do not fit on the paper of page ${idInText(page.id)}: ${named(outer.map(s => s.shape.id))}; move them inside the paper, or leave the page as it is`,
    message: kit.message("The shapes do not fit on the paper"),
  }
}

// 広さ area の外へ出ている、ページ page のつなぐものの id: 描いた通り道か文字の所が出ている物。それが無ければ（断るかを決める外枠 extentOf は、
// キャプションの見えない枠も数えるので）、1 つだけで測った外枠が出ている物
function linesOutside(catalog: CoreCatalog, page: ItemPage, area: Size, setting: SettingReader): string[] {
  const areas = portAreasOf(catalog, page)
  const kinds = byConnector(catalog, page)
  const drawn = kinds.flatMap(([def, list]) =>
    (def.drawnPathsOf?.(list as ConnectorData[], areas, setting) ?? [])
      .filter(d => d.points.some(p => !inside({ ...p, w: 0, h: 0 }, area)) || d.parts.some(p => !inside(p.rect, area)))
      .map(d => d.id),
  )
  if (drawn.length > 0) return drawn
  return kinds.flatMap(([def, list]) =>
    list
      .filter(
        line => !inside(def.bounds?.([line as ConnectorData], areas, setting) ?? { x: 0, y: 0, w: 0, h: 0 }, area),
      )
      .map(line => line.id),
  )
}

// ページ page の形と線が、ページの広さに収まらない断り（収まれば FITS。可変ページは伸びる向きには印刷区画を増やして広がるので、伸びない向きだけ紙 1 枚に収める）
function drawnDeclined(catalog: CoreCatalog, page: ItemPage): Declined | typeof FITS {
  const area = pageArea(catalog, page).size
  const setting = settingsAt(catalog, page)
  const extent = extentOf(catalog, page, setting)
  if (extent === NO_EXTENT || inside(extent, area)) return FITS
  const shapes = shapesDeclined(catalog, page)
  if (shapes !== FITS) return shapes
  const lines = linesOutside(catalog, page, area, setting)
  return {
    declined: `lines go outside the paper of page ${idInText(page.id)}${lines.length > 0 ? `: ${named(lines)}` : ""} (its shapes fit); move the shapes they join away from the edge of the paper or change the way the lines go, or leave the page as it is`,
    message: kit.message("The lines do not fit on the paper"),
  }
}
