// ステージに開く物を替える操作: ブック・ブックの外のページとバインダ・ページ・バインダ・参照エントリを開く・閉じると、
// 開いている物が変わったとき（AI やほかの画面の書き込み・Undo）に、開いている物と選択を合わせる

import { anchorIds } from "./annotation"
import {
  findBinder,
  findPage,
  findReference,
  foundPage,
  lineupOf,
  lineupWithoutHiddenOf,
  NO_BINDER,
  NO_PAGE,
  pagesIn,
  pagesOf,
  referencesOf,
} from "./book"
import type { CoreCatalog, PageTypeId } from "./core-catalog"
import type { Library } from "./folders"
import type { Outermost } from "./folders-tree"
import type { Point } from "./geom"
import { type PaperChoice, type ResolvedPaper, resolvePaper } from "./paper"
import { referencePage, targetInSight, UNSEEN } from "./references"
import { sameData } from "./same"
import type { BinderEntry, BinderMeta, Book, BookMeta, Page, ReferenceEntry } from "./schema/book"
import {
  binderOf,
  editingBackground,
  latestOpenedIn,
  NO_AREA,
  NO_OPENED_PAGES,
  NO_ORIGIN,
  NO_PAPER,
  NO_REFERENCE,
  NO_SELECTION,
  NO_SHIFT,
  NOT_EDITING,
  NOTHING_OPENED,
  type Opened,
  type OpenedPage,
  type OpenedReference,
  ORIGIN,
  openedEntry,
  openedReference,
  paperOf,
  pointOrOrigin,
  type Stage,
  shownPageId,
  withOpenedPage,
} from "./stage"
import { closePrintPreview, edited, leave } from "./stage-mode"
import { settle } from "./stage-viewport"

// ページ page の紙を、ステージに置く紙に決める（タイプ type のプレゼンテーションが紙を置かなければ NO_PAPER）
function stagePaper(catalog: CoreCatalog, page: PaperChoice & Pick<Page, "type">): ResolvedPaper | typeof NO_PAPER {
  const presentation = catalog.presentations.get(catalog.pageTypes.get(page.type)?.presentation ?? "")
  return presentation?.paper === false ? NO_PAPER : resolvePaper(catalog, page)
}

// ページの中身をずらした量（印刷区画の数。ずらしていなければ持たない）
const shiftOf = (page: Page): Point | typeof NO_SHIFT => page.shift ?? NO_SHIFT

// ページを開いたステージ: 知らされた初めの位置を捨て、紙を置くなら初めの位置に合わせる印を立てる（表示領域は測り直すまで待つ）。
// 開いたページの並びに開いたページを足す（ステージエントリが替われば、前の並びを捨ててから）
function opening(stage: Stage, opened: Opened): Stage {
  const kept = sameData(openedEntry(stage.opened), opened.outermost) ? stage.openedPages : NO_OPENED_PAGES
  return {
    ...stage,
    opened,
    openedPages: withOpenedPage(kept, opened),
    edits: "items",
    start: null,
    starting: opened.kind === "page" && opened.paper !== NO_PAPER,
    measured: false,
  }
}

const entryOf = (book: Pick<Book, "id">): Outermost => ({ kind: "book", id: book.id })

// ステージエントリ outermost のページ page を開いた形（タイプ・紙・ずらした量はページから写す）
function openedAt(catalog: CoreCatalog, outermost: Outermost, page: Page): OpenedPage {
  return {
    kind: "page",
    outermost,
    page: page.id,
    type: page.type as PageTypeId,
    paper: stagePaper(catalog, page),
    area: NO_AREA,
    shift: shiftOf(page),
    origin: NO_ORIGIN,
  }
}

// ブック book の参照エントリ reference を開いた形（選んだページは無し・広さは知らせを待つ）
const openedRef = (book: Pick<BookMeta, "id">, reference: string, chosen: string = NO_PAGE): OpenedReference => ({
  kind: "reference",
  outermost: entryOf(book),
  reference,
  chosen,
  area: NO_AREA,
})

// ブック book の、見せる並び（lineupWithoutHiddenOf）の最初を開いた形: 最初がページならそのページ、バインダならその最初のページ（空のバインダならバインダ）、参照エントリならそれ。並びが空なら何も開かない
function openedFirst(catalog: CoreCatalog, book: BookMeta): Opened {
  const [first] = lineupOf(lineupWithoutHiddenOf(book))
  if (!first) return { kind: "none", outermost: entryOf(book) }
  if (first.kind === "reference") return openedRef(book, first.id)
  return first.kind === "page"
    ? openedAt(catalog, entryOf(book), first)
    : openedIn(catalog, book, first.id, NO_OPENED_PAGES)
}

// ブック book のバインダ binder を開いた形: 見せる並び（lineupWithoutHiddenOf）の中の、開いたページの並び pages にある一番新しいページ
// （無ければ最初のページ。空なら、バインダ。バインダが無ければ何も開かない）
function openedIn(catalog: CoreCatalog, book: BookMeta, binder: string, pages: readonly string[]): Opened {
  const found = findBinder(lineupWithoutHiddenOf(book), binder)
  if (found === NO_BINDER) return { kind: "none", outermost: entryOf(book) }
  const latest = latestOpenedIn(
    pages,
    found.lineup.map(p => p.id),
  )
  const first = found.lineup.find(p => p.id === latest) ?? found.lineup[0]
  return first
    ? openedAt(catalog, entryOf(book), first)
    : { kind: "binder", outermost: entryOf(book), binder: found.id, type: found.pageType as PageTypeId }
}

// ブックを開く（並びの最初）。開いたページの並びは、同じブックを開き直すときも捨てる。
// ずらす量は紙の左上に戻し（初めの位置 start が届いたらそこへ合わせる。starting）、印刷プレビューは閉じる（開く前の倍率に戻す）
export function openBook(catalog: CoreCatalog, stage: Stage, book: BookMeta): Stage {
  const forgot = { ...edited(stage), openedPages: NO_OPENED_PAGES }
  return settle(leave(opening(forgot, openedFirst(catalog, book))), ORIGIN)
}

// ブックの外のページ page を開く（ずらす量と印刷プレビューは openBook と同じ）。もう開いていれば、同じ値を返す
export function openOutsidePage(catalog: CoreCatalog, stage: Stage, page: Page): Stage {
  const to = openedAt(catalog, { kind: "page", id: page.id }, page)
  const was = stage.opened === NOTHING_OPENED ? undefined : stage.opened.outermost
  return sameData(to.outermost, was) ? stage : settle(leave(opening(edited(stage), to)), ORIGIN)
}

// ブックの外のバインダ binder を開く: page のページ（名指さなければ最初のページ。そのバインダに無いページなら最初のページ）。ずらす量と印刷プレビューは openBook と同じ。
// そのバインダをもう開いていれば、名指したページへ替えるだけ（名指さない・背景編集モードの間は、同じ値を返す。そのページをもう開いていれば、印刷プレビューを閉じるだけ）
export function openOutsideBinder(catalog: CoreCatalog, stage: Stage, binder: BinderMeta, page?: string): Stage {
  const { lineup } = lineupWithoutHiddenOf(binder)
  const found = lineup.find(p => p.id === page) ?? lineup[0]
  if (!found) return stage
  const o = stage.opened
  if (o !== NOTHING_OPENED && o.outermost.kind === "binder" && o.outermost.id === binder.id) {
    if (page !== undefined && shownPageId(o) === found.id) return closePrintPreview(stage)
    if (page === undefined || editingBackground(stage)) return stage
  }
  return settle(leave(opening(edited(stage), openedAt(catalog, { kind: "binder", id: binder.id }, found))), ORIGIN)
}

// 開いているブックのページを開く（開いているブックの、あるページだけ）。ずらす量は紙の左上に戻す（初めの位置が届いたらそこへ合わせる）。
// 印刷プレビューの間なら閉じて、そのページの編集にする（開いていたページなら、閉じるのと同じ）
export function openPage(catalog: CoreCatalog, stage: Stage, book: BookMeta, page: string): Stage {
  const o = stage.opened
  const at = findPage(lineupWithoutHiddenOf(book), page)
  const found = at === NO_PAGE ? undefined : at.page
  if (o === NOTHING_OPENED || o.outermost.id !== book.id || !found) return stage
  if (shownPageId(o) === page) return closePrintPreview(stage)
  if (editingBackground(stage)) return stage // 背景編集モードの間は、ページを替えない
  const to = openedAt(catalog, entryOf(book), found)
  return sameData(to, o) ? stage : settle(leave(opening(edited(stage), to)), ORIGIN)
}

// 開いているブックのバインダを開く（中の、開いたページの並びにある一番新しいページ。無ければ最初のページ。空ならバインダ）。
// そのバインダのページか、そのバインダをもう開いていれば、印刷プレビューを閉じるだけ
export function openBinder(catalog: CoreCatalog, stage: Stage, book: BookMeta, binder: string): Stage {
  const o = stage.opened
  if (o === NOTHING_OPENED || o.outermost.id !== book.id || findBinder(book, binder) === NO_BINDER) return stage
  if (binderOf(book, o) === binder) return closePrintPreview(stage)
  if (editingBackground(stage)) return stage
  return settle(leave(opening(edited(stage), openedIn(catalog, book, binder, stage.openedPages))), ORIGIN)
}

// 開いているブックの参照エントリ reference を開く（指す先がバインダなら、選んだページ chosen。名指さなければ、そのバインダの見せる並びの中の、
// 開いたページの並びにある一番新しいページ。どちらも無ければ最初のページ）。指す先は書庫 library で引く。ずらす量は左上に戻す。
// それをもう開いていれば、ページを替えるだけ（名指さなければ印刷プレビューを閉じるだけ）。背景編集モードの間は替えない
export function openReference(
  library: Library,
  stage: Stage,
  book: BookMeta,
  reference: string,
  chosen?: string,
): Stage {
  const o = stage.opened
  const ref = findReference(book, reference)
  if (o === NOTHING_OPENED || o.outermost.id !== book.id || !ref) return stage
  if (editingBackground(stage)) return stage
  if (o.kind === "reference" && o.reference === reference && (chosen === undefined || chosen === o.chosen))
    return closePrintPreview(stage)
  const target = targetInSight(library, ref)
  const ids = target !== UNSEEN && target.kind === "binder" ? target.binder.lineup.map(p => p.id) : NO_OPENED_PAGES
  const to = openedRef(book, reference, chosen ?? latestOpenedIn(stage.openedPages, ids))
  return settle(leave(opening(edited(stage), to)), ORIGIN)
}

// 開いているブックが変わったときに合わせる。開いていたページが残っていればそのページ（タイプと紙は決め直す）、
// 無くなっていれば（隠しページになったときも。見せる並び lineupWithoutHiddenOf で見る）隣（下の neighbourOf）。空のバインダを開いていて、バインダにページが入ったら、その最初のページ。
// 開くものが変わったときだけ、ずらす量を紙の左上に戻し（初めの位置が届いたらそこへ合わせる）、選択を捨てる。同じページで紙も同じまま中身をずらした（ページの shift が変わった）なら、
// 中身が画面の同じ所に見えるよう、ずらした分だけパンを合わせ、プレゼンテーションが知らせた広さもその分だけ先に変える（知らせ直す前に範囲に収め直して打ち消さないように）。
// 選択からは、開いているページ（バインダ背景を直している間は、そのバインダ背景のページ）に無くなった物（AI やほかの画面が消した物、Undo で無くなった物）を外す。
// そのブックを開いていなければ、同じ値を返す
export function followBook(catalog: CoreCatalog, stage: Stage, book: Book, before?: Book): Stage {
  const next = followOpened(catalog, stage, lineupWithoutHiddenOf(book), before && lineupWithoutHiddenOf(before))
  if (next.opened === NOTHING_OPENED || next.opened.outermost.id !== book.id) return next
  const found = findPage(book, shownPageId(next.opened))
  if (next.edits !== "binder-background") return selectionKept(next, foundPage(found))
  return selectionKept(next, found === NO_PAGE || found.binder === NO_BINDER ? undefined : found.binder.background)
}

// 開いているブックの外のページ page が変わったときに合わせる（followBook の、開いていたページが残っているときと同じ）。そのページを開いていなければ、同じ値を返す
export function followOutsidePage(catalog: CoreCatalog, stage: Stage, page: Page): Stage {
  const o = stage.opened
  if (o === NOTHING_OPENED || o.kind !== "page" || o.outermost.kind !== "page" || o.outermost.id !== page.id)
    return stage
  return selectionKept(followShown(catalog, stage, o, page), page)
}

// 開いているブックの外のバインダ binder が変わったときに合わせる（before は変わる前のそのバインダ）: 開いていたページが残っていればそのページ（followBook と同じ）、
// 無くなっていれば、変わる前の並びで後ろにあった残りのページ、無ければ前にあった残りのページ、無ければ最初のページ。そのバインダを開いていなければ、同じ値を返す
export function followOutsideBinder(
  catalog: CoreCatalog,
  stage: Stage,
  binder: BinderEntry,
  before?: BinderEntry,
): Stage {
  const o = stage.opened
  if (o === NOTHING_OPENED || o.kind !== "page" || o.outermost.kind !== "binder" || o.outermost.id !== binder.id)
    return stage
  const { lineup } = lineupWithoutHiddenOf(binder)
  const found = lineup.find(p => p.id === o.page)
  if (found) return selectionKept(followShown(catalog, stage, o, found), found)
  const left = new Map(lineup.map(p => [p.id, p]))
  const next = nearIn(before ? lineupWithoutHiddenOf(before).lineup.map(p => p.id) : [], o.page, left) ?? lineup[0]
  if (!next) return stage
  return settle(leave(opening(stage, openedAt(catalog, o.outermost, next))), ORIGIN)
}

// 書庫が変わったとき、開いている参照エントリ（ブック book の物）に合わせる（now は今の書庫、before は変わる前の書庫）: 指すバインダで選んだページが無くなったら、
// 変わる前の並びで後ろにあった残りのページ、無ければ前にあった残りのページ、無ければ選ばない（最初のページ）にして、広さを捨て、左上に戻す。参照エントリを開いていなければ、同じ値を返す
export function followReference(stage: Stage, book: Book, now: Library, before?: Library): Stage {
  const o = openedReference(stage.opened)
  const ref = o === NO_REFERENCE || o.outermost.id !== book.id ? undefined : findReference(book, o.reference)
  if (o === NO_REFERENCE || !ref || o.chosen === NO_PAGE || referencePage(now, ref, o.chosen) === o.chosen) return stage
  const binder = ref.of.kind === "binder" ? now.folders[ref.of.id] : undefined
  const left = new Map(binder?.folderRole === "binder" ? binder.lineup.map(p => [p.id, p.id]) : [])
  const was = before?.folders[ref.of.id]
  const ids = was?.folderRole === "binder" ? was.lineup.map(p => p.id) : []
  const chosen = nearIn(ids, o.chosen, left) ?? NO_PAGE
  return settle(leave(opening(stage, { ...o, chosen, area: NO_AREA })), ORIGIN)
}

// 開いているブックでないステージエントリのページが、ブック book の中へ移されたとき、またはブックの外のバインダ into の中へ移されたときに合わせる:
// 同じページを、移った先の物として開いた形にする（倍率・ずらす量・選択はそのまま）。ブックでないステージエントリを開いていない・そのページが移った先に無ければ、同じ値を返す
export function followInto(catalog: CoreCatalog, stage: Stage, into: Book | BinderEntry): Stage {
  const o = stage.opened
  if (o === NOTHING_OPENED || o.kind !== "page" || o.outermost.kind === "book") return stage
  const binder = "kind" in into
  const found = binder ? into.lineup.find(p => p.id === o.page) : foundPage(findPage(into, o.page))
  if (!found) return stage
  const outermost: Outermost = binder ? { kind: "binder", id: into.id } : entryOf(into)
  const opened = { ...openedAt(catalog, outermost, found), area: o.area }
  return selectionKept({ ...stage, opened }, found)
}

// 並び ids の中で id の隣に在る、残っているページ（left に在る物）: 後ろにあった物、無ければ前にあった物。id が並びに無い・どちらも無ければ undefined
function nearIn<P>(ids: readonly string[], id: string, left: ReadonlyMap<string, P>): P | undefined {
  const at = ids.indexOf(id)
  if (at < 0) return undefined
  const after = ids.slice(at + 1).find(i => left.has(i))
  const prior = ids
    .slice(0, at)
    .reverse()
    .find(i => left.has(i))
  return left.get(after ?? prior ?? "")
}

// 選択から、開いているページ shown に無くなった物を外す
function selectionKept(next: Stage, shown: Page | undefined): Stage {
  if (next.selection.length === 0) return next
  const ids = shown ? anchorIds(shown) : new Set<string>()
  const kept = next.selection.filter(id => ids.has(id))
  if (kept.length === next.selection.length) return next
  return kept.length === 0 ? { ...next, selection: NO_SELECTION, editing: NOT_EDITING } : { ...next, selection: kept }
}

function followOpened(catalog: CoreCatalog, stage: Stage, book: Book, before?: Book): Stage {
  const o = stage.opened
  if (o === NOTHING_OPENED || o.outermost.id !== book.id) return stage
  if (o.kind === "reference" && findReference(book, o.reference)) return stage
  const found = o.kind === "page" ? foundPage(findPage(book, o.page)) : undefined
  if (o.kind === "page" && found) return followShown(catalog, stage, o, found)
  const opened = neighbourOf(catalog, book, o, before)
  return sameData(opened, o) ? stage : settle(leave(opening(stage, opened)), ORIGIN)
}

// 開いているページ o が found に変わったときに合わせる（タイプと紙は決め直す。紙が同じで中身をずらしたなら、パンと広さを合わせる）
function followShown(catalog: CoreCatalog, stage: Stage, o: OpenedPage, found: Page): Stage {
  const paper = stagePaper(catalog, found)
  if (sameData(paper, o.paper)) {
    const was = pointOrOrigin(o.shift)
    const now = found.shift ?? ORIGIN
    const sheetNow = paperOf(stage)
    const sheet = sheetNow === NO_PAPER ? undefined : sheetNow
    if (was.x === now.x && was.y === now.y) return stage
    const dx = sheet ? (now.x - was.x) * sheet.w : 0
    const dy = sheet ? (now.y - was.y) * sheet.h : 0
    const base = o.area === NO_AREA ? sheet : o.area
    const opened: OpenedPage = {
      ...o,
      shift: shiftOf(found),
      area: base ? { w: base.w + dx, h: base.h + dy } : NO_AREA,
    }
    return settle({ ...stage, opened }, { x: stage.pan.x - dx * stage.zoom, y: stage.pan.y - dy * stage.zoom })
  }
  // 紙が変われば、プレゼンテーションが知らせた広さは捨てる（知らせ直すまで紙 1 枚）
  return settle({ ...stage, opened: openedAt(catalog, o.outermost, found) }, stage.pan)
}

// 開いていたもの was が無くなった（か、空のバインダだった）ときに開くもの:
// - 空のバインダを開いていた: バインダが残っていれば、その最初のページ（まだ空ならバインダのまま）
// - バインダの中のページを開いていた: 変わる前のブックで同じバインダの後ろにあった残りのページ、無ければ前にあった残りのページ、無ければそのバインダ（空）
// - ほか（バインダも無くなった・並びに直に入っていたページ）: 変わる前のブックで後ろにあった残りのページ、無ければ前にあった残りのページ
// どれも無ければ、並びの最初
function neighbourOf(catalog: CoreCatalog, book: Book, was: Opened, before?: Book): Opened {
  if (was.kind === "none") return openedFirst(catalog, book)
  const left = new Map(pagesOf(book).map(p => [p.id, p]))
  const near = (ids: readonly string[], id: string): Page | undefined => nearIn(ids, id, left)
  const binder = before ? binderOf(before, was) : was.kind === "binder" ? was.binder : NO_BINDER
  if (binder !== NO_BINDER && findBinder(book, binder) !== NO_BINDER) {
    const inBinder = (b: Book) => pagesIn(b, binder).map(e => e.id)
    const now = new Set(inBinder(book))
    const next =
      was.kind === "page" && before
        ? near(
            inBinder(before).filter(i => i === was.page || now.has(i)),
            was.page,
          )
        : undefined
    return next ? openedAt(catalog, entryOf(book), next) : openedIn(catalog, book, binder, NO_OPENED_PAGES)
  }
  // 並びに直に入っていたページか参照エントリ: 隣のタブ（バインダの中はページごとに数える）
  const tabs = (b: Book) => lineupOf(b).flatMap(e => (e.kind === "binder" ? e.lineup.map(p => p.id) : [e.id]))
  const refs = new Map(referencesOf(book).map(r => [r.id, r]))
  const id = was.kind === "page" ? was.page : was.kind === "reference" ? was.reference : NO_PAGE
  const next =
    before && id !== NO_PAGE
      ? nearIn<Page | ReferenceEntry>(tabs(before), id, new Map<string, Page | ReferenceEntry>([...left, ...refs]))
      : undefined
  if (next && next.kind === "reference") return openedRef(book, next.id)
  return next ? openedAt(catalog, entryOf(book), next as Page) : openedFirst(catalog, book)
}

// 何も開いていない状態にする（開いていたブックが無くなったときなど）
export function closeBook(stage: Stage): Stage {
  return stage.opened !== NOTHING_OPENED
    ? settle(
        leave({ ...edited(stage), opened: NOTHING_OPENED, openedPages: NO_OPENED_PAGES, start: null, starting: false }),
        ORIGIN,
      )
    : stage
}
