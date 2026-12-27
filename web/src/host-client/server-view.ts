// 窓から常駐に知らせる物（窓が見ているもの viewOf・利用者が直している物 editLocksOf と recordLocksOf）と、
// 常駐が頼んだ物（ブックか、ブックの外のページ・バインダ）を窓に出すこと（showIn）。読むのは store の状態とインスタンス（viewOf は台帳も）

import type { z } from "zod"
import { findReference, NO_PAGE } from "../core/book"
import type { CoreCatalog } from "../core/core-catalog"
import { referencePage } from "../core/references"
import { NOTHING_OPENED, type Stage, WHOLE_RANGE } from "../core/stage"
import {
  type BookScreen,
  currentKindOf,
  recentBookScreen,
  recentLastingBookScreen,
  screenOfStage,
  shownRecords,
  shownScreens,
  type WindowState,
} from "../core/window"
import { currentStage, MAX_STAGES } from "../core/workspace"
import type { OpenTo } from "../store/actions"
import { NO_STAGE } from "../store/dialogs"
import type { MatomezuInstance } from "../store/instance"
import type { MatomezuState } from "../store/state"
import type { ShowSchema } from "./server-schemas"

// ステージ stage が開いている物: entry はステージエントリ（ブックか、ブックの外のページ・バインダ。何も開いていなければ無い）、page はページの id（ブックの外のページなら、そのページ。
// 参照エントリを開いていれば、見せている指す先のページ）
const openedOf = (state: MatomezuState, stage: Stage) => {
  const opened = stage.opened
  if (opened === NOTHING_OPENED) return { page: null, mode: stage.mode.kind }
  const book = state.books[opened.outermost.id]
  const ref = opened.kind === "reference" && book ? findReference(book, opened.reference) : undefined
  const page =
    opened.kind === "page"
      ? opened.page
      : opened.kind === "reference" && ref
        ? referencePage(state, ref, opened.chosen)
        : NO_PAGE
  return {
    entry: { kind: opened.outermost.kind, id: opened.outermost.id },
    page: page === NO_PAGE ? null : page,
    mode: stage.mode.kind,
  }
}

// ブックスクリーン book 1 枚が見ているもの: カレントのステージの entry・page・mode・selection と、ステージ（左から）の並び stages と、ステージを分けられるか canSplit
function bookScreenView(state: MatomezuState, book: BookScreen) {
  const ws = book.stages
  const stage = currentStage(ws)
  return {
    ...openedOf(state, stage),
    selection: stage.selection,
    stage: stage.id,
    stages: (state.narrowForStages ? [stage] : ws.stages).map(s => ({ id: s.id, ...openedOf(state, s) })),
    canSplit: !state.narrowForStages && ws.stages.length < MAX_STAGES,
  }
}

// 見えているブックスクリーン（描く順）
const shownBookScreensInOrder = (catalog: CoreCatalog, win: WindowState): readonly BookScreen[] =>
  shownScreens(catalog, win).flatMap(id =>
    win.screens.filter((s): s is BookScreen => s.id === id && s.stages !== undefined),
  )

// 窓が見ているもの。current はカレントスクリーンの種類（ステージを並べるスクリーンなら book-screen、そうでなければ plain-screen）。
// entry・page・mode（編集か印刷プレビューか）・selection は、見えているブックスクリーンのうちいちばん最近カレントにした物の、カレントのステージのもの（何も開いていなければ entry は無い）。
// 見えているブックスクリーンが無ければ、いちばん最近カレントにしたブックスクリーンの物を hidden に分けて添える（見えていない物として、常駐は開いたことにしない）。
// ほかにも見えているブックスクリーン（一時スクリーンは除く）があれば、alsoShown に同じ形で並べ、それぞれと上の 1 枚に、見えているスクリーンの何番目か（shownAt。1 から、描く順）を付ける。
// ブックスクリーンが 1 枚も無ければ、bookScreen が NO_BOOK_SCREEN。
// records は、見えているスクリーンが見せるレコード（種類 kind と id。カレントスクリーンの物は current: true）の並び（描く順。無ければ添えない）
const NO_BOOK_SCREEN = "none"
export function viewOf(catalog: CoreCatalog, state: MatomezuState) {
  const win = state.window
  const shownRows = shownRecords(catalog, win)
  const records =
    shownRows.length === 0
      ? {}
      : { records: shownRows.map(r => ({ kind: r.kind, id: r.id, ...(r.current ? { current: true } : {}) })) }
  const current = currentKindOf(win)
  const shown = shownScreens(catalog, win)
  const shownBooks = shownBookScreensInOrder(catalog, win)
  const book = recentBookScreen({ screens: shownBooks, order: win.order })
  if (!book) {
    const hidden = recentBookScreen(win)
    return hidden
      ? { current, ...records, hidden: bookScreenView(state, hidden) }
      : { current, ...records, bookScreen: NO_BOOK_SCREEN }
  }
  const at = (s: BookScreen) => ({ shownAt: shown.indexOf(s.id) + 1 })
  const also = shownBooks.filter(s => s.id !== book.id && !s.transient)
  return also.length === 0
    ? { current, ...records, ...bookScreenView(state, book) }
    : {
        current,
        ...records,
        ...bookScreenView(state, book),
        ...at(book),
        alsoShown: also.map(s => ({ ...at(s), ...bookScreenView(state, s) })),
      }
}

// 窓のどこかのブックスクリーン（見えていない物も）のステージに開いているステージエントリの id（重ねない。常駐は AI がこれをゴミ箱に入れるのを断る）
export const openedEntriesOf = (state: MatomezuState): string[] => [
  ...new Set(
    state.window.screens.flatMap(s =>
      (s.stages?.stages ?? []).flatMap(st => (st.opened === NOTHING_OPENED ? [] : [st.opened.outermost.id])),
    ),
  ),
]

// 利用者が直している物（useEditLock）を、ページかブックの id → その中の物の id の並びにまとめたもの（常駐はこれを変える AI のアクションを断る）
export const editLocksOf = (state: MatomezuState): Record<string, string[]> =>
  groupLocks(state, l => ("within" in l ? l.within : undefined))

// 利用者が直しているレコード（useRecordEditLock）を、対象の種類の id → レコードの id の並びにまとめたもの（常駐はこれを変える AI のアクションを断る）
export const recordLocksOf = (state: MatomezuState): Record<string, string[]> =>
  groupLocks(state, l => ("subject" in l && !("record" in l) ? l.subject : undefined))

// 利用者が直しているレコードのアノテーション（useAnnotationEditLock にレコードを渡した物）を、対象の種類の id → レコードの id → アノテーションの id の並びにまとめたもの（常駐はこれを変える AI のアクションを断り、期限でも消さない）
export function recordNoteLocksOf(state: MatomezuState): Record<string, Record<string, string[]>> {
  const locks: Record<string, Record<string, string[]>> = {}
  for (const l of Object.values(state.editLocks)) {
    if (!("record" in l)) continue
    const of = locks[l.subject] ?? {}
    const now = of[l.record] ?? []
    locks[l.subject] = { ...of, [l.record]: [...now, ...l.ids.filter(id => !now.includes(id))] }
  }
  return locks
}

// 利用者が直しているブックのアノテーション（useAnnotationEditLock にブックを渡した物）を、ブックかブックの外のバインダの id → アノテーションの id の並びにまとめたもの
// （常駐はこれを変える AI のアクションを断り、期限でも消さない）
export const bookNoteLocksOf = (state: MatomezuState): Record<string, string[]> =>
  groupLocks(state, l => ("book" in l ? l.book : undefined))

// この窓が進めているレコード（useTendRecords）の id の並び（重なりを除く）
export const tendingOf = (state: MatomezuState): string[] => [...new Set(Object.values(state.tending).flat())]

// 利用者が直している物を、keyOf が答えた id ごとに、直している物の id の並び（重なりを除く）にまとめる（答えない物は入れない）
function groupLocks(
  state: MatomezuState,
  keyOf: (lock: MatomezuState["editLocks"][string]) => string | undefined,
): Record<string, string[]> {
  const locks: Record<string, string[]> = {}
  for (const l of Object.values(state.editLocks)) {
    const key = keyOf(l)
    if (key === undefined) continue
    const now = locks[key] ?? []
    locks[key] = [...now, ...l.ids.filter(id => !now.includes(id))]
  }
  return locks
}

// 常駐が頼んだ物（ブックか、ブックの外のページ・バインダ）を出す。ステージも split も言わなければ、窓に出す（もう開いていればカレントスクリーンにし、無ければ新しいブックスクリーン）。
// ステージを言えばそのステージに、split なら分けて右にできたステージに出す。ブックで mode が print-preview なら、印刷プレビューで出す
// （印刷範囲は、バインダを言えばそのバインダ、ページを言えばそのページ、どちらも言わなければブックの全部）
export function showIn(instance: MatomezuInstance, show: z.infer<typeof ShowSchema>) {
  const { actions, state } = instance
  const page = show.page === undefined ? {} : { page: show.page }
  const to: OpenTo =
    show.to === "page"
      ? { to: "page", page: show.page }
      : show.to === "binder"
        ? { to: "binder", binder: show.binder, ...page }
        : { to: "book", book: show.book, ...page }
  const stage =
    show.stage === undefined && !show.split ? actions.openToStage(to, NO_STAGE) : placedStage(instance, show, to)
  if (stage === NO_STAGE || show.to !== "book" || show.mode !== "print-preview") return
  // 印刷プレビューは、ページの中身で紙を並べるので、中身が届いてから
  actions.whenContentsHeld(stage, () => {
    const range = show.binder ? [show.binder] : show.page ? [show.page] : WHOLE_RANGE
    if (state.getState().books[show.book]) actions.openPrintPreview(stage, range)
  })
}

// 開く物 to を、言われたステージ（split なら、分けて右にできたステージ）に出して、出したステージを答える（出せなければ NO_STAGE）
// ステージを名指さなければ、view が答えるブックスクリーン（見えているうち最近カレントにした物。無ければ、いちばん最近カレントにした物）のカレントのステージ。一時スクリーンは選ばない
function placedStage(
  { actions, state, catalog }: MatomezuInstance,
  show: z.infer<typeof ShowSchema>,
  to: OpenTo,
): string {
  const win = state.getState().window
  const lasting = { screens: shownBookScreensInOrder(catalog.core, win).filter(s => !s.transient), order: win.order }
  const from = show.stage ?? (recentBookScreen(lasting) ?? recentLastingBookScreen(win))?.stages.current
  if (from === undefined) return NO_STAGE
  if (!show.split) return actions.openToStage(to, from)
  const before = (screenOfStage(state.getState().window, from)?.stages.stages ?? []).map(s => s.id)
  actions.split(from)
  const added = screenOfStage(state.getState().window, from)?.stages.stages.find(s => !before.includes(s.id))
  return added ? actions.openToStage(to, added.id) : NO_STAGE
}
