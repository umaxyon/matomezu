// ステージ: 画面の見える領域の 1 つ。ブックを 1 つ開くか、何も開いていない。ブックを開いたら、そのページを 1 つ開き
// （ページが無ければ開かない）、開いたページの紙を置く。表示領域の大きさ・倍率・ずらす量と、置こうとしているアイテム・選択を持つ
// （道具はステージではなく、道具の組ごとに窓が持つ。core/tools.ts）。
// ここはステージの形と、開いている物・紙・広さ・モードを読む関数。ステージを変える操作は、表示領域の大きさ・倍率・ずらす量・描く広さを core/stage-viewport.ts、
// モード（背景編集・印刷プレビュー）と選択・置こうとしているアイテム・その場の編集を core/stage-mode.ts、開く・ブックの変わりに合わせるのを core/stage-open.ts に置く。
// ずらす量は、いつも範囲に収めた値で持つ（収めるのはステージの操作だけで、描く側は直さない）。
// 操作はデータを書き換えず、新しい値を返す（変わらなければ同じものを返す）

import { findPage, foundPage, NO_BINDER, NO_PAGE } from "./book"
import type { ItemId } from "./catalog"
import type { CoreCatalog, PageTypeId } from "./core-catalog"
import { isInOutermost } from "./def/action"
import type { EditList } from "./def/page-type"
import { type Folders, type Library, pageIn } from "./folders"
import {
  binderBackgroundIdOf,
  type Outermost,
  openableBookMetaIn,
  outsideAsked,
  outsideBinderIn,
  outsideBinderMetaIn,
  outsidePageMetaIn,
} from "./folders-tree"
import type { Point, Size } from "./geom"
import type { AskedOutermost } from "./inspect"
import type { LibraryAndBooks } from "./library"
import type { ResolvedPaper } from "./paper"
import type { ItemPage } from "./placed"
import type { Book, BookMeta } from "./schema/book"
import type { ShownDraft } from "./shown-draft"
import { paperOrigin } from "./viewport"

// 開いているブックと、その中で開いているもの。開いているものは 3 通り:
// - none: ブックを開いているが、ページが 1 枚も無い（ステージが何も開いていないのは、Stage の opened が NOTHING_OPENED）
// - binder: 空のバインダ（中のページが 1 枚も無い。type はバインダが入れるページのタイプ）
// - page: ページ。ページのタイプと、描く紙を写して持つ（開くときと、ブックが変わったときに決め直す）。
//   area は、プレゼンテーションが描く広さ（可変ページで、印刷区画を並べた広さ）。プレゼンテーションが知らせるまでと、紙 1 枚で描くページでは NO_AREA。
//   shift は、開いたページの中身をずらした量（ページの shift を写す。ずらしていなければ NO_SHIFT。変わったらパンを合わせる）。
//   origin は、位置をデータに持たないプレゼンテーションが、描く中身を右・下へずらした量（印刷区画の数。プレゼンテーションが広さと一緒に知らせる。ずらさなければ NO_ORIGIN。変わったらパンを合わせる）
// - reference: 並びの参照エントリ（core/references.ts）。指す先を見るだけで描く（ページを開いていないので、選ぶことも、置くことも、アノテーション（伝言・マーク）を付けることも始まらない）。
//   描くページ・紙・見た目は持たず、描く側が書庫から毎回引く（指す先はほかのブックで変わる）。chosen は、バインダを指すときに選んだページ（選んでいなければ NO_PAGE で、最初のページ）。
//   area は、描く側が知らせた、描いた広さ（知らせるまでと、描く物が無いときは NO_AREA）
// ページが入っているバインダは持たない（ブックから引く。core/book.ts の findPage）
export type Opened = OpenedNone | OpenedBinder | OpenedPage | OpenedReference

interface OpenedBook {
  outermost: Outermost // 開いているステージエントリ
}

interface OpenedNone extends OpenedBook {
  kind: "none"
}

interface OpenedBinder extends OpenedBook {
  kind: "binder"
  binder: string // バインダの id
  type: PageTypeId
}

export interface OpenedPage extends OpenedBook {
  kind: "page"
  page: string // 開いているページの id
  type: PageTypeId
  paper: ResolvedPaper | typeof NO_PAPER // 描く紙（プレゼンテーションが紙を置かなければ NO_PAPER）
  area: Size | typeof NO_AREA
  shift: Point | typeof NO_SHIFT
  origin: Point | typeof NO_ORIGIN
}

export interface OpenedReference extends OpenedBook {
  kind: "reference"
  reference: string // 参照エントリの id
  chosen: string
  area: Size | typeof NO_AREA
}

// 開いたページの area・印刷プレビューの area の、広さを持たない（紙 1 枚で描く・プレゼンテーションがまだ知らせていない）ときの値
export const NO_AREA = "none"

// 開いたページの shift の、中身をずらしていないときの値
export const NO_SHIFT = "none"

// 開いたページの origin の、描く中身をずらさないときの値
export const NO_ORIGIN = "none"

// ステージの opened の、何も開いていない（ブックもブックの外のページ・バインダも開いていない）ときの値
export const NOTHING_OPENED = "none"

// ステージが無いときの値（ステージを持たない所から開いたダイアログ・向け先がステージでないときなど）
export const NO_STAGE = "none"
export { NO_PAGE } from "./book"

// 開いている物にページのタイプが無い（ページも空のバインダも開いていない）ときの値
export const NO_PAGE_TYPE = "none"

// 紙が無い（ページを開いていないか、プレゼンテーションが紙を置かない）ときの値
export const NO_PAPER = "none"

// ステージの placing の、置こうとしている物が無いときの値
export const NO_PLACING = "none"

// 開いている物のステージエントリ（何も開いていない・ステージが無ければ undefined）
export const openedEntry = (opened: Opened | typeof NOTHING_OPENED | undefined): Outermost | undefined =>
  opened === undefined || opened === NOTHING_OPENED ? undefined : opened.outermost

// ページを開いていれば、その開いているもの（開いていなければ NO_PAGE）
export const openedPage = (opened: Opened | typeof NOTHING_OPENED): OpenedPage | typeof NO_PAGE =>
  opened !== NOTHING_OPENED && opened.kind === "page" ? opened : NO_PAGE

// 開いているページの id（ページを開いていなければ NO_PAGE）
export const shownPageId = (opened: Opened | typeof NOTHING_OPENED): string => {
  const o = openedPage(opened)
  return o === NO_PAGE ? NO_PAGE : o.page
}

// 開いているページのタイプ（空のバインダを開いていれば、バインダが入れるタイプ。どちらでもなければ NO_PAGE_TYPE）
export const shownType = (opened: Opened | typeof NOTHING_OPENED): PageTypeId | typeof NO_PAGE_TYPE =>
  opened !== NOTHING_OPENED && (opened.kind === "page" || opened.kind === "binder") ? opened.type : NO_PAGE_TYPE

// ずらした量か初めの位置（無ければ原点）
export const pointOrOrigin = (p: Point | typeof NO_SHIFT | typeof NO_ORIGIN): Point => (p === NO_SHIFT ? ORIGIN : p)

// ステージの見え方: 開いたページを編集するか、印刷プレビュー（開いたブックの、印刷範囲のページの印刷区画を並べて、見るだけ）か。
// 印刷プレビューの間、ずらす量と倍率は並べた広さ area（プレゼンテーションが知らせるまでは NO_AREA）で決め、開く前の倍率とずらす量 back を閉じたときに戻す。
// 開いたページはそのまま持つ（閉じたらそのページの編集に戻る）。印刷範囲 range は、印刷プレビューを閉じると消える（残さない）
export type StageMode =
  | { kind: "edit" }
  | { kind: "print-preview"; area: Size | typeof NO_AREA; back: { zoom: number; pan: Point }; range: PrintRange }

// 印刷範囲: ステージエントリの全部（WHOLE_RANGE）か、並べるエントリ（ステージエントリの並びのバインダ・ページ・参照エントリと、バインダの中のページ）の id
export type PrintRange = typeof WHOLE_RANGE | readonly string[]
export const WHOLE_RANGE = "whole"

// ステージ stage の印刷範囲（印刷プレビューの間でないか、ステージが無ければ WHOLE_RANGE）
export const printRangeOf = (stage: Pick<Stage, "mode"> | null | undefined): PrintRange =>
  stage?.mode.kind === "print-preview" ? stage.mode.range : WHOLE_RANGE

// 置こうとしている物: アイテムと、置くときに渡す項目の値（NO_PROPS なら、アイテムの既定の項目で置く）
export interface Placing {
  item: ItemId
  props: Readonly<Record<string, unknown>> | typeof NO_PROPS
}

// 置こうとしている物の props の、項目の値を渡さない（アイテムの既定の項目で置く）ときの値
export const NO_PROPS = "none"

// その場の編集をしていないときの値（Editing・StageEditing）
export const NOT_EDITING = "none"

// その場の編集の名前: 編集していなければ NOT_EDITING、しているなら何の編集かをプラグインが kit.name で付けた名前（<プラグインの id>:<名前>）
export type Editing = typeof NOT_EDITING | `${string}:${string}`

// ステージが持つ、その場の編集: 名前と、その場の編集の下書き（書いている字などを、データを変えずに重ねて描く物。置いていなければ NO_EDITING_DRAFT）。
// 下書きはその場の編集の中に持つので、編集を終える（NOT_EDITING にする）と一緒に消える。プラグインに見せるのは名前だけ（editingOf）
export type StageEditing =
  | typeof NOT_EDITING
  | { name: Exclude<Editing, typeof NOT_EDITING>; draft: ShownDraft | typeof NO_EDITING_DRAFT }

export const NO_EDITING_DRAFT = "none"

// ステージのその場の編集の名前（編集していなければ NOT_EDITING）
export const editingOf = (stage: Pick<Stage, "editing">): Editing =>
  stage.editing === NOT_EDITING ? NOT_EDITING : stage.editing.name

// ステージのその場の編集の下書き（無ければ NO_EDITING_DRAFT）
export const editingDraftOf = (stage: Pick<Stage, "editing">): ShownDraft | typeof NO_EDITING_DRAFT =>
  stage.editing === NOT_EDITING ? NO_EDITING_DRAFT : stage.editing.draft

export interface Stage {
  id: string
  opened: Opened | typeof NOTHING_OPENED // 何も開いていなければ NOTHING_OPENED
  // 開いているステージエントリの中で開いたページの id（新しい順・重ねない。参照エントリで選んだページも入る）。バインダや参照エントリを開くと、
  // その並びにある一番新しいものを開く。窓の中だけで持ち、ステージエントリが替わる・ブックを開き直す・閉じると捨てる
  openedPages: readonly string[]
  mode: StageMode
  zoom: number
  pan: Point // ずらす量（viewport.ts）
  // 範囲に収める前のずらす量（表示領域の大きさが変わったら、ここから収め直す。広がって元の大きさに戻れば、元の位置に戻る）
  panBeforeClamp: Point
  view: Size | null // 表示領域の大きさ（測るまでは null）
  // 直している並び: ページの items か、背景（ページの slide。背景を持つタイプの、背景編集モードの間）。開くページやブックが替わると items に戻る
  edits: EditList
  placing: Placing | typeof NO_PLACING // 置こうとしている物（ツールボックスなどで選んだもの。置くか取り消すまで）
  selection: readonly string[] // 選んでいる物の id（開いているページのアイテムや、ページのフィールドの中の物）
  // 選んでいる物を、今その場で何として編集しているかと、その下書き（選びが替わる・開くものが変わる・道具を替えると終わる）。編集していなければ "none"
  editing: StageEditing
  // 初めの位置で表示領域の左上に置く紙の点（中身の載った印刷区画の左上。ビューが知らせる。開くたびに捨て、知らせるまでは null で紙の左上）
  start: Point | null
  // 開いてから、まだ利用者もコマンドも見え方を動かしておらず、初めの位置に合わせ終えていないか（start と広さが届き、表示領域を測ったら合わせて下ろす）
  starting: boolean
  // 開いてから表示領域を測ったか（開くとページ一覧などの出入りで表示領域の幅が変わるので、測ってから初めの位置に合わせる）
  measured: boolean
}

// 紙を置く位置（表示領域の左上から）と、倍率をかける前の大きさ（可変ページは、プレゼンテーションが知らせた広さ。areaOf）
export interface Placement {
  x: number
  y: number
  w: number
  h: number
  zoom: number
}

// 紙の左上（ずらす量・点の初めの値）
export const ORIGIN: Point = { x: 0, y: 0 }
// 開いたページがまだ無いときの openedPages
export const NO_OPENED_PAGES: readonly string[] = []
// 開いたページの並び pages に、opened が見せるページ（ページか、参照エントリで選んだページ）を一番新しいものとして足した並び（見せるページが無ければ pages のまま）
export function withOpenedPage(pages: readonly string[], opened: Opened): readonly string[] {
  const page = opened.kind === "page" ? opened.page : opened.kind === "reference" ? opened.chosen : NO_PAGE
  return page === NO_PAGE || pages[0] === page ? pages : [page, ...pages.filter(p => p !== page)]
}

// 開いたページの並び pages のうち、ids（バインダの見せる並びのページ）にある一番新しいもの（無ければ NO_PAGE）
export const latestOpenedIn = (pages: readonly string[], ids: readonly string[]): string =>
  pages.find(p => ids.includes(p)) ?? NO_PAGE

// 何も選んでいない選択
export const NO_SELECTION: readonly string[] = []
// 編集の間のモード
export const EDIT_MODE: StageMode = { kind: "edit" }

export function newStage(id: string, opened: Opened | typeof NOTHING_OPENED = NOTHING_OPENED): Stage {
  return {
    id,
    opened,
    openedPages: opened === NOTHING_OPENED ? NO_OPENED_PAGES : withOpenedPage(NO_OPENED_PAGES, opened),
    mode: EDIT_MODE,
    zoom: 1,
    pan: ORIGIN,
    panBeforeClamp: ORIGIN,
    view: null,
    edits: "items",
    placing: NO_PLACING,
    selection: NO_SELECTION,
    editing: NOT_EDITING,
    start: null,
    starting: false,
    measured: false,
  }
}

// ステージに出す紙の大きさ（ページを開いていないか、プレゼンテーションが紙を置かないなら NO_PAPER）
export const paperOf = (stage: Pick<Stage, "opened">): Size | typeof NO_PAPER => {
  const o = openedPage(stage.opened)
  return o === NO_PAGE || o.paper === NO_PAPER ? NO_PAPER : o.paper.size
}

// 参照エントリを開いていれば、その開いているもの（開いていなければ NO_REFERENCE）
export const NO_REFERENCE = "none"

export const openedReference = (opened: Opened | typeof NOTHING_OPENED): OpenedReference | typeof NO_REFERENCE =>
  opened !== NOTHING_OPENED && opened.kind === "reference" ? opened : NO_REFERENCE

// ステージに描く広さ（プレゼンテーションが知らせた広さ。無ければ紙 1 枚。紙が無ければ NO_PAPER）。ずらす量の範囲・紙の枠の大きさ・全体を収める倍率は、これで決める
export function areaOf(stage: Pick<Stage, "opened">): Size | typeof NO_PAPER {
  const ref = openedReference(stage.opened)
  if (ref !== NO_REFERENCE) return ref.area === NO_AREA ? NO_PAPER : ref.area
  const paper = paperOf(stage)
  const o = openedPage(stage.opened)
  return paper === NO_PAPER || o === NO_PAGE ? NO_PAPER : o.area === NO_AREA ? paper : o.area
}

// ずらす量の範囲・全体を収める倍率を決める広さ: 印刷プレビューの間は並べた広さ（知らせるまでは null）、ほかは areaOf
export function extentOf(stage: Pick<Stage, "opened" | "mode">): Size | null {
  if (stage.mode.kind === "print-preview")
    return stage.opened !== NOTHING_OPENED && stage.mode.area !== NO_AREA ? stage.mode.area : null
  const area = areaOf(stage)
  return area === NO_PAPER ? null : area
}

// 印刷プレビューの間か（間は、選ぶ・置く・その場の編集・右プレスメニューを始めず、ブックを変えるアクションを止める。stageBlocks）
export const previewing = (stage: Pick<Stage, "mode">): boolean => stage.mode.kind === "print-preview"

// 見え方が mode のステージから行うと止めるアクションか: 印刷プレビューの間の、ステージエントリの中の物を変えるアクション（ブック・ページ・ページのアノテーションが対象の物。
// 印刷プレビューの間も行う印 inPrintPreview のあるものを除く）。止めるのはそのステージから行う物だけで、AI やほかのステージは止めない。
// changes は、アクションが変える物の見方: "target" は対象のとおり、"opened-entry" は、対象に依らず開いているステージエントリを変える物として扱う
// （許可スコープを書いたコマンドが行う、一覧が対象のアクション）
export function stageBlocks(
  catalog: CoreCatalog,
  mode: StageMode["kind"],
  action: string,
  changes: "target" | "opened-entry" = "target",
): boolean {
  const def = catalog.actions.get(action)
  const inEntry = changes === "opened-entry" || isInOutermost(def?.target)
  return mode === "print-preview" && inEntry && def?.inPrintPreview !== "runs"
}

// 開いている物 opened のブック（何も開いていない・開いている物がブックでない・表 books に無ければ undefined）
export const openedBook = (
  books: Readonly<Record<string, Book>>,
  opened: Opened | typeof NOTHING_OPENED | undefined,
): Book | undefined =>
  opened !== undefined && opened !== NOTHING_OPENED && opened.outermost.kind === "book"
    ? books[opened.outermost.id]
    : undefined

// ステージで開いている物 opened のブックの、ブックメタ（中身を持っていないブックも。ブックを開いていない・もう無ければ undefined）。ブックの中の物を開くのは、これで足りる
export const openedBookMeta = (
  library: Library,
  opened: Opened | typeof NOTHING_OPENED | undefined,
): BookMeta | undefined =>
  opened !== undefined && opened !== NOTHING_OPENED && opened.outermost.kind === "book"
    ? openableBookMetaIn(library, opened.outermost.id)
    : undefined

// ステージで開いている物 opened のうち、アクションを使えるかを問う相手: ブックか、ブックでないステージエントリ（ブックの外のページ・バインダ）なら開いているページ 1 枚。
// 何も開いていない・もう無ければ undefined
export function askedOutermostOf(
  from: LibraryAndBooks,
  opened: Opened | typeof NOTHING_OPENED | undefined,
): AskedOutermost | undefined {
  // 問いはブックメタとページメタで組む（中身を持っていない物にも、持っているときと同じ答え。組んだブックが在れば、それを渡せば inspect がブックメタに落とす）
  if (opened === undefined || opened === NOTHING_OPENED) return undefined
  const { kind, id } = opened.outermost
  const book = kind === "book" ? (from.books[id] ?? openableBookMetaIn(from, id)) : undefined
  if (book) return { book }
  if (kind === "book" || opened.kind !== "page") return undefined
  const binder = kind === "binder" ? outsideBinderMetaIn(from, id) : undefined
  const page = kind === "page" ? outsidePageMetaIn(from, id) : binder?.lineup.find(p => p.id === opened.page)
  if (!page) return undefined
  const asked = outsideAsked(from.folders, page)
  return binder ? { ...asked, binder } : asked
}

// 開いているものが入っているバインダの id（空のバインダを開いていればそのバインダ。バインダの外のページか、何も開いていなければ NO_BINDER）
export function binderOf(book: BookMeta, opened: Opened | typeof NOTHING_OPENED): string {
  if (opened === NOTHING_OPENED) return NO_BINDER
  if (opened.kind === "binder") return opened.binder
  if (opened.kind !== "page") return NO_BINDER
  const at = findPage(book, opened.page)
  const binder = at === NO_PAGE ? NO_BINDER : at.binder
  return binder === NO_BINDER ? NO_BINDER : binder.id
}

// 背景編集モードの間か（ステージが、ページの slide を背景として直しているか、バインダ背景を直している間）
export const editingBackground = (stage: Pick<Stage, "edits">): boolean => stage.edits !== "items"

// ステージが今直しているページの id: バインダ背景を直している間は、開いているページのバインダのバインダ背景のページ、ほかは開いているページ
// （ページを開いていない・バインダ背景が無ければ NO_PAGE）。直す物を名指す所（コマンドの宛先と許可スコープ・描く所）は、これで決める
export function editedPageId(stage: Pick<Stage, "opened" | "edits">, folders: Folders): string {
  const page = shownPageId(stage.opened)
  if (stage.edits !== "binder-background" || page === NO_PAGE) return page
  return binderBackgroundIdOf(folders, page) ?? NO_PAGE
}

// 紙の置き場所（紙が無ければ NO_PAPER）
export function placement(stage: Pick<Stage, "opened" | "pan" | "zoom">): Placement | typeof NO_PAPER {
  const paper = areaOf(stage)
  if (paper === NO_PAPER) return NO_PAPER
  const origin = paperOrigin(stage.pan)
  return { x: origin.x, y: origin.y, w: paper.w, h: paper.h, zoom: stage.zoom }
}

// 表示領域の中の点（左上から）を、紙の上の点に直す（紙が無ければ NO_PAPER）
export function toPaper(stage: Pick<Stage, "opened" | "pan" | "zoom">, p: Point): Point | typeof NO_PAPER {
  const at = placement(stage)
  if (at === NO_PAPER) return NO_PAPER
  return { x: (p.x - at.x) / at.zoom, y: (p.y - at.y) / at.zoom }
}

// ステージが開いている物 opened（outermost は、そのステージエントリの id）の中の、id のページ: ブックならその中のページ、ブックの外のページならそのページ自身、
// ブックの外のバインダならその中のページ。開いている物に無いページ・無ければ null（プラグイン API の usePageById が読む）
export function openedPageById(from: LibraryAndBooks, opened: { outermost: string }, id: string): ItemPage | null {
  const book = from.books[opened.outermost]
  if (book) return foundPage(findPage(book, id)) ?? null
  if (opened.outermost === id) return pageIn(from.pages, id) ?? null
  return outsideBinderIn(from, opened.outermost)?.lineup.find(p => p.id === id) ?? null
}
