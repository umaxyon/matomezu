// 書庫の画面のコマンド: 選んでいる物（右クリックのメニューからは右クリックした物、ツリーのキーからはツリーで今いる行）を開く・名前を変える・ゴミ箱に入れる・（ブックやバインダの中の物を）消す、中にブック・フォルダを作る、
// ドラッグで落とした物を動かす、矢印キーでツリーの行・中身の一覧の隣の行へ移る、書庫の履歴を元に戻す・やり直す（library-revert で、最後の画面の履歴の段が変えた所を置き直す）。
// 置き直しても何も変わらない書庫の履歴の段は、動かして飛ばし、その次の書庫の履歴の段を置き直す。断られたらトーストで知らせる。その間のほかの変更とぶつかって断られた（土台かアクションが断った）なら、
// 2 行目にそう出し、その画面の履歴の段を捨てる（次はその前の画面の履歴の段を置き直す）。認可ステップが止めた（ロック中など）なら、その画面の履歴の段は動かさない
// キーとキーの範囲は library/keys.ts

import { NO_PAGE } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import { ANY_PAGE_TYPE } from "../../../core/def/action"
import { NO_STATE } from "../../../core/def/plugin-state"
import { inBackyard, placeOf } from "../../../core/entries"
import { NO_NAME, namingOf, rowTitle } from "../../../core/entry-titles"
import { type Folders, UNREADABLE_ID } from "../../../core/folders"
import { inTrash, isKeptSystemFolder, systemFolderOf } from "../../../core/folders-tree"
import type { Point } from "../../../core/geom"
import { LIBRARY_HISTORY } from "../../../core/history"
import { inSight, referableTarget } from "../../../core/references"
import type { OpenTo } from "../../../store/actions"
import {
  type CommandActions,
  enabledHereOf,
  inVisitorWindow,
  type ScreenCommandContext,
  tryPerformOf,
  unreadableItemsIn,
} from "../../../store/commands/def"
import { BOOK_CREATE } from "../book-new/book-create"
import { restoreSteps } from "../history"
import { kit } from "../kit"
import { ENTRY_LOCK, ENTRY_UNLOCK } from "../lock"
import { duplicateRefusal } from "../pages/commands"
import { duplicatesPages } from "../pages/page-duplicate"
import { workdesksOf } from "../participant/workdesks"
import { refusalMessage } from "../utils/refusal"
import { type Choosing, type Chosen, chooseLookOf } from "./choosing"
import {
  LIBRARY_NEW_BOOK_DIALOG,
  LIBRARY_NEW_FOLDER_DIALOG,
  LIBRARY_REMOVE_DIALOG,
  LIBRARY_RENAME_DIALOG,
} from "./dialog"
import type { Drop } from "./drop"
import {
  holderForNew,
  holderForNewPage,
  holdsEntries,
  placedInBook,
  placedOutsideBooks,
  placedOutsideTrash,
  removesInside,
} from "./entries"
import { ENTRY_DUPLICATE } from "./entry-duplicate"
import { ENTRY_MOVE, ENTRY_MOVE_OVER, ENTRY_RENAME, FOLDER_CREATE } from "./entry-move"
import { ENTRY_REMOVE } from "./entry-remove"
import { ENTRY_TRASH } from "./entry-trash"
import { contentIdsOf, type RowKind } from "./library-rows"
import { openFromLibrary, openSplitFromLibrary, opensBeside, placeChosen } from "./open-from"
import { type BookOpened, bookOpenedFrom, NOT_OPENED, type OpenTarget, openTargetOf } from "./open-target"
import { PAGE_CREATE } from "./page-create"
import { LIBRARY_REFERENCE_ADD, LIBRARY_REFERENCE_REMOVE } from "./reference-actions"
import { bookOfReference, referenceEntryOf } from "./reference-entries"
import { LIBRARY_REVERT, libraryRevertArgs } from "./revert"
import { choosingIn, runChosen, runShownRowCommand } from "./screen"
import { unreadableShownIn } from "./show-unreadable"
import { entryOfRow, rowFolderOf, type ShownRowsDef, shownRowsDefsOf, shownRowsOf } from "./shown-row-defs"
import { type LibraryShown, libraryShownOf, libraryShownReadsOf } from "./shown-rows"
import {
  LIBRARY_CHOOSING,
  LIBRARY_COLUMNS,
  LIBRARY_FOLDER,
  LIBRARY_FOUND_PICKED,
  LIBRARY_LIST_KEPT,
  LIBRARY_PICKED,
  LIBRARY_QUERY,
  LIBRARY_UNFOLDED,
} from "./state"
import { systemFolderIdOf } from "./system-folders"
import { arrivedAt, openedFolderOf, shownFolderOf, type TreeRow, treeCurrentOf, treeRowsOf } from "./tree"
import { createdIn, isDeskRow, realOf } from "./workdesk-rows"

// 作る物を問うときの名前（名前は問いに渡らない。行う前は許可スコープから出した所で問い、run を呼ばない。作るブックは空のブックで問う。定義と機能台帳の「認可ステップ」）
const ASKED_TITLE = "-"

// 最後の書庫の履歴の段を、from の向きに置き直す（ステージエントリの画面の履歴の restore と同じ決まり。plugins/base/history/index.ts）
function restore(ctx: ScreenCommandContext, a: CommandActions, from: "undo" | "redo"): void {
  const to = from === "undo" ? "before" : "after"
  const steps = [...ctx.libraryHistory[from]].reverse()
  restoreSteps(ctx, a, LIBRARY_HISTORY, from, steps, {
    perform: step => ({ done: a.perform(LIBRARY_REVERT.id, libraryRevertArgs(step, to)) }),
    tries: s => tryPerformOf(a)(LIBRARY_REVERT.id, libraryRevertArgs(s, to)),
  })
}

export const LIBRARY_UNDO = kit.defineScreenCommand({
  id: "library-undo",
  readsSubjects: libraryShownReadsOf,
  title: "Undo in the library",
  performs: [LIBRARY_REVERT.id],
  whileSent: "waits",
  run: (ctx, a) => restore(ctx, a, "undo"),
  when: () => true,
  enabled: ctx => ctx.libraryHistory.undo.length > 0,
})

export const LIBRARY_REDO = kit.defineScreenCommand({
  id: "library-redo",
  readsSubjects: libraryShownReadsOf,
  title: "Redo in the library",
  performs: [LIBRARY_REVERT.id],
  whileSent: "waits",
  run: (ctx, a) => restore(ctx, a, "redo"),
  when: () => true,
  enabled: ctx => ctx.libraryHistory.redo.length > 0,
})

// 書庫の画面の右クリックのメニュー: 行（ツリーの行・中身の一覧のアイコン）のメニューと、中身の一覧の何も無い所のメニュー（受け取るのは、開いているフォルダ）
export const LIBRARY_ENTRY_CONTEXT = kit.name("library-entry-context")
export const LIBRARY_FOLDER_CONTEXT = kit.name("library-folder-context")
// 書庫の画面の、ブックの中身に並ぶ参照エントリの行のメニュー（受け取るのは、参照エントリの id。エントリのコマンドが参照エントリの id を受けないよう、行のメニューとは分ける）
export const LIBRARY_REFERENCE_CONTEXT = kit.name("library-reference-context")
// 「ページ新規作成」を押して開く、ページのタイプの一覧のメニュー（受け取るのは、作る先のフォルダ。行はメニューが自分で出す）
export const LIBRARY_ADD_PAGE_MENU = kit.name("library-add-page-menu")
// LibraryView が開くメニュー（LibraryView を描くウィジェットが、contextMenus に書く）
export const LIBRARY_CONTEXT_MENUS = [
  LIBRARY_ENTRY_CONTEXT,
  LIBRARY_FOLDER_CONTEXT,
  LIBRARY_REFERENCE_CONTEXT,
  LIBRARY_ADD_PAGE_MENU,
] as const

// コマンドが受け取る物: エントリ entry か、フォルダ folder（何も無い所のメニューから）か、ツリーで今いる行（at）。
// 書庫の右クリックのメニューが受け取る物も、この形（pressed は、メニューを開いた画面の位置。続けてメニューを開くコマンドが使う）
type Named = ({ entry: string } | { folder: string } | { at: "tree" } | { at: "found" }) & { pressed?: Point }

// フォルダの下に映す物: 作業机と映す行（コマンドは readsSubjects に libraryShownReadsOf を書き、その種類を読む）と、システムフォルダの下に映すバックヤード
const shownIn = (ctx: ScreenCommandContext): LibraryShown =>
  libraryShownOf(
    ctx.catalog,
    workdesksOf(ctx.catalog, ctx.read, ctx.folders),
    shownRowsOf(ctx.catalog, ctx.read),
    inVisitorWindow(ctx),
  )

const openedIn = (ctx: ScreenCommandContext): string =>
  openedFolderOf(ctx.folders, ctx.pluginState(LIBRARY_FOLDER), shownIn(ctx))

// 呼ばれた場所の書庫の画面で、中身の一覧に出しているフォルダ（映す行の一覧を出したままなら、そのシステムフォルダ）
function contentsIn(ctx: ScreenCommandContext): string {
  const listed = ctx.pluginState(LIBRARY_LIST_KEPT)
  return shownFolderOf(
    ctx.folders,
    ctx.pluginState(LIBRARY_FOLDER),
    listed === NO_STATE ? undefined : listed,
    shownIn(ctx),
  )
}

// 検索と、映す行の一覧を出したままにするのをやめる（中身の一覧に、開いているフォルダの中身を出す）
function stopListing(ctx: ScreenCommandContext, a: CommandActions): void {
  if (ctx.pluginState(LIBRARY_QUERY) !== NO_STATE) a.resetPluginState(LIBRARY_QUERY)
  if (ctx.pluginState(LIBRARY_LIST_KEPT) !== NO_STATE) a.resetPluginState(LIBRARY_LIST_KEPT)
}

// 呼ばれた場所の書庫の画面で選んでいる行の id（選んでいなければ undefined）
function pickedIn(ctx: ScreenCommandContext): string | undefined {
  const picked = ctx.pluginState(LIBRARY_PICKED)
  return picked === NO_STATE ? undefined : picked
}

// コマンドが扱うエントリ: 受け取ったエントリ・フォルダ。ツリーからなら、ツリーで今いる行。検索の結果からなら、そこで選んでいる行（無ければツリーで今いる行）。何も受け取らなければ、呼ばれた場所の書庫の画面で選んでいる行（無ければ、扱う物は無い）
function entryOf(ctx: ScreenCommandContext, named?: Named): string | undefined {
  const picked = pickedIn(ctx)
  if (!named) return picked
  if ("entry" in named) return named.entry
  if ("folder" in named) return named.folder
  const found = named.at === "found" ? ctx.pluginState(LIBRARY_FOUND_PICKED) : NO_STATE
  return found !== NO_STATE ? found : treeCurrentOf(ctx.folders, openedIn(ctx), picked, shownIn(ctx))
}

// コマンドが扱う、受け取ったエントリ（フォルダを受け取ったとき（何も無い所のメニュー）は、扱わない。そのフォルダは、右クリックした物でない）のうち、
// in が扱うと答えた物: 名前を変える物はゴミ箱の外のどこに在っても（placedOutsideTrash）、ゴミ箱に入れる物は書庫ホームかフォルダの直下に在る物（placedOutsideBooks）、
// 写す物はブックかバインダの中か、書庫ホームかフォルダの直下のページ・バインダ・ブック（duplicates）
type Handles = (folders: Folders, entry: string, catalog: CoreCatalog) => unknown
// バックヤードの中の物（システムフォルダの下に映したブックとその中の物）は、どれも扱わない（開くだけ）
const handled = (ctx: ScreenCommandContext, handles: Handles, named?: Named): string | undefined => {
  const entry = named && "folder" in named ? undefined : entryOf(ctx, named)
  return entry !== undefined && !inBackyard(ctx.folders, entry) && handles(ctx.folders, entry, ctx.catalog)
    ? entry
    : undefined
}

// 名前を変える物: ゴミ箱の外のどこかに在る物（システムフォルダは名前を変えられない）
const renames: Handles = (folders, entry) =>
  placedOutsideTrash(folders, entry) !== undefined && systemFolderOf(folders[entry]) === undefined
// ゴミ箱に入れる物: 書庫ホームかフォルダの直下に在る物（システムフォルダは、定義が機能台帳に無い間だけ）
const trashes: Handles = (folders, entry, catalog) =>
  placedOutsideBooks(folders, entry) !== undefined && !isKeptSystemFolder(folders, entry, catalog.systemFolders)

// 消す物: ブックやバインダの中に在る物（removesInside。直下の物はゴミ箱に入れる）
const removes: Handles = (folders, entry) => removesInside(folders, entry)

// 呼ぶ引数で出すか（accepts）: 名指した物から found が扱う物を見つけるときだけ
const findsNamed =
  (found: (ctx: ScreenCommandContext, named: Named | undefined) => unknown) =>
  (ctx: ScreenCommandContext, named: Named | undefined): boolean =>
    found(ctx, named) !== undefined
const handlesNamed = (handles: Handles) => findsNamed((ctx, named) => handled(ctx, handles, named))

// 新しいブック・フォルダを作る先のフォルダ: エントリを受け取ったら、それが書庫ホームかフォルダのとき、その中。
// フォルダを受け取ったら（何も無い所のメニュー）、ボタンと同じに、それがブック・バインダなら、それを入れているフォルダ。
// 作業机とその下の行なら、ボタンと同じにワークルームのフォルダ（作れないので、認可ステップに止められる）
// バックヤードの中（システムフォルダの下に映したブックとその中）には作らない
const holder = (ctx: ScreenCommandContext, named?: Named): string | undefined => {
  if (named && "folder" in named)
    return inBackyard(ctx.folders, named.folder)
      ? undefined
      : holderForNew(ctx.folders, createdIn(ctx.folders, named.folder))
  const entry = entryOf(ctx, named)
  if (entry !== undefined && isDeskRow(entry)) return holderForNew(ctx.folders, createdIn(ctx.folders, entry))
  return entry !== undefined && !inBackyard(ctx.folders, entry) && holdsEntries(ctx.folders, entry) ? entry : undefined
}

// 扱う行が、システムフォルダの下に映す行なら、その行の id と、行を映すシステムフォルダの行の id と名乗り（shown-row-defs.ts。ほかの行なら undefined）
function shownRowAt(
  ctx: ScreenCommandContext,
  named?: Named,
): { id: string; folder: string; def: ShownRowsDef } | undefined {
  const id = named && "folder" in named ? undefined : entryOf(ctx, named)
  const mark = id === undefined ? undefined : rowFolderOf(shownIn(ctx).rows, id)
  const def = mark === undefined ? undefined : shownRowsDefsOf(ctx.catalog).get(mark)
  const folder = mark === undefined ? undefined : systemFolderIdOf(ctx.folders, mark)
  return id !== undefined && def !== undefined && folder !== undefined ? { id, folder, def } : undefined
}

// 扱う行が、実のエントリを指さない映す行なら、shownRowAt と同じ物（指す行は、指す物として開く）
function plainShownRowAt(ctx: ScreenCommandContext, named?: Named): ReturnType<typeof shownRowAt> {
  const row = shownRowAt(ctx, named)
  return row === undefined || entryOfRow(shownIn(ctx).rows, row.id) !== undefined ? undefined : row
}

// 扱う行が、ゴミ箱か読めない物のフォルダの中の物を指す映す行なら、ツリーで移る先（その物。表に無い物は、読めない物のフォルダ）
function awayRowAt(ctx: ScreenCommandContext, named?: Named): Pick<TreeRow, "id" | "holder" | "holds"> | undefined {
  const row = shownRowAt(ctx, named)
  const entry = row === undefined ? undefined : entryOfRow(shownIn(ctx).rows, row.id)
  if (entry === undefined) return undefined
  const place = placeOf(ctx.folders, entry)
  if (place === undefined) return { id: UNREADABLE_ID, holder: UNREADABLE_ID, holds: true }
  return inTrash(ctx.folders, entry) ? { id: entry, holder: place.holder.id, holds: false } : undefined
}

// 開く行（行の id・種類・読めるか）。作業机とその下の行は、実の物の種類で開く（作業机・実の物が無い行は、フォルダとして）
function openedRow(ctx: ScreenCommandContext, named?: Named) {
  const entry = named && "folder" in named ? undefined : entryOf(ctx, named)
  if (entry === undefined) return undefined
  const shown = shownIn(ctx)
  // 実のエントリを指す映す行は、指す物を開く
  const id = entryOfRow(shown.rows, entry) ?? entry
  const real = realOf(shown.desks, ctx.folders, id)
  const kind: RowKind | undefined =
    placeOf(ctx.folders, real)?.ref.kind ??
    (isDeskRow(id) ? "folder" : bookOfReference(ctx.folders, id) ? "reference" : undefined)
  if (kind === undefined) return undefined
  const readable = isDeskRow(id) || kind === "page" || id in ctx.folders
  return { row: { id, kind, readable }, shown }
}

// 開く行き先（フォルダは中へ入る。表に行の無い物・ゴミ箱の中の物は開かない）
function opening(ctx: ScreenCommandContext, named?: Named): Exclude<OpenTarget, typeof NOT_OPENED> | undefined {
  const found = openedRow(ctx, named)
  if (found === undefined) return undefined
  const target = openTargetOf(ctx.folders, found.row, found.shown)
  return target === NOT_OPENED ? undefined : target
}

// 分割で開くブックとページ（ブックスクリーンに開く行だけ。「画面を分割」で出した書庫のスクリーンでは開かない: 開く先が上の段に決まっている。参照エントリを置くために選んでいる間も開かない）
function splitOpening(ctx: ScreenCommandContext, named?: Named): BookOpened | undefined {
  if (opensBeside(ctx) || choosingIn(ctx)) return undefined
  const found = openedRow(ctx, named)
  return found === undefined ? undefined : bookOpenedFrom(ctx.folders, found.row, found.shown)
}

// 選んでいる物 choosing での、扱う行の扱い（chooseLookOf。行が無ければ undefined）
function lookIn(ctx: ScreenCommandContext, choosing: Choosing, named?: Named) {
  const entry = named && "folder" in named ? undefined : entryOf(ctx, named)
  return entry === undefined ? undefined : chooseLookOf(ctx.folders, choosing, entry, shownIn(ctx), typeIn(ctx))
}

// ページ id のタイプを引く口（読めないページは undefined）
const typeIn =
  (ctx: ScreenCommandContext) =>
  (page: string): string | undefined => {
    const meta = ctx.pageMeta(page)
    return meta === NO_PAGE ? undefined : meta.type
  }

// 選んでいる物 choosing で、扱う行を選んだときの物（選べない行なら undefined）
const chosenIn = (ctx: ScreenCommandContext, choosing: Choosing, named?: Named) => lookIn(ctx, choosing, named)?.chosen

// 選んだ物 chosen を使う: 参照エントリを置くか（placeChosen）、ページを選んで始めたコマンドに渡す（runChosen）
function applyChosen(ctx: ScreenCommandContext, a: CommandActions, choosing: Choosing, chosen: Chosen): void {
  if ("page" in chosen) runChosen(ctx, a, chosen.choosing, chosen.page)
  else placeChosen(ctx, a, choosing, chosen)
}

// 書庫で選んでいる間の開く: 選べる行は、選んで使う（applyChosen）。中へ入れる行（chooseLookOf）は中身の一覧で中へ入る（窓には開かない）。ほかの行は何もしない
function openWhileChoosing(ctx: ScreenCommandContext, a: CommandActions, choosing: Choosing, named?: Named): void {
  const look = lookIn(ctx, choosing, named)
  if (look?.chosen) {
    applyChosen(ctx, a, choosing, look.chosen)
    return
  }
  if (!look?.enters) return
  const found = openedRow(ctx, named)
  const target = found === undefined ? NOT_OPENED : openTargetOf(ctx.folders, found.row, found.shown)
  if (target === NOT_OPENED) return
  if (target.to === "folder") goTo(ctx, a, { id: target.folder, holder: target.folder, holds: true })
  else if (target.to === "book") goTo(ctx, a, { id: target.book, holder: target.book, holds: true })
}

// 書庫で選んでいる間に、選べる行を選んで使う（applyChosen。参照エントリを置くために選んでいる間は、その行の吹き出しの［参照を置く］・［ここに置く］）。選べない行・選んでいない間は何もしない
export const LIBRARY_CHOOSE_PLACE = kit.defineScreenCommand({
  id: "library-choose-place",
  readsSubjects: libraryShownReadsOf,
  title: "Add reference",
  performs: [LIBRARY_REFERENCE_ADD.id],
  run: (ctx, a, named: Named | undefined) => {
    const choosing = choosingIn(ctx)
    const chosen = choosing && chosenIn(ctx, choosing, named)
    if (choosing && chosen) applyChosen(ctx, a, choosing, chosen)
  },
  performsWith: (ctx, named) => {
    const choosing = choosingIn(ctx)
    const chosen = choosing && chosenIn(ctx, choosing, named)
    return chosen && !("page" in chosen) ? [{ action: LIBRARY_REFERENCE_ADD.id, args: chosen }] : []
  },
  when: ctx => choosingIn(ctx) !== undefined,
})

// 参照を置く…（書庫の右クリックのメニュー）が指す物: 受け取った行の実の物が、書庫の見える所の、バインダの外のページかバインダのとき（参照エントリを置くために選んでいる間は出さない）
function placeable(ctx: ScreenCommandContext, named?: Named): Choosing | undefined {
  if (choosingIn(ctx)) return undefined
  const entry = named && "folder" in named ? undefined : entryOf(ctx, named)
  if (entry === undefined) return undefined
  const real = realOf(shownIn(ctx).desks, ctx.folders, entry)
  const kind = placeOf(ctx.folders, real)?.ref.kind
  if (kind !== "page" && kind !== "binder") return undefined
  return referableTarget(ctx.folders, { kind, id: real }) ? { choose: "book", of: { kind, id: real } } : undefined
}

// 参照を置く…: 受け取ったページかバインダを指す参照エントリを置くブックを、書庫で選び始める（選んでいる行は外す。書庫は開いたまま）
export const LIBRARY_REFERENCE_PLACE = kit.defineScreenCommand({
  id: "library-reference-place",
  readsSubjects: libraryShownReadsOf,
  title: "Place reference…",
  run: (ctx, a, named: Named | undefined) => {
    const choosing = placeable(ctx, named)
    if (choosing === undefined) return
    a.updatePluginState(LIBRARY_CHOOSING, () => choosing)
    a.resetPluginState(LIBRARY_PICKED)
  },
  when: ctx => choosingIn(ctx) === undefined,
  accepts: findsNamed(placeable),
})

// 開く: フォルダは中身の一覧で中へ入り、ブック・ページ・バインダ・ブックの外のページは窓に出す（書庫の画面の行を 2 回押す・Enter・右クリックのメニューの「開く」の、ただ 1 つの道）。
// 名指した物が開けるときだけ出す（フォルダも）。参照エントリを置くために選んでいる間は、窓に出さず（openWhileChoosing）、右クリックのメニューにも出さない
export const LIBRARY_ENTRY_OPEN = kit.defineScreenCommand({
  id: "library-entry-open",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Open",
  run: (ctx, a, named: Named | undefined) => {
    const choosing = choosingIn(ctx)
    if (choosing) return openWhileChoosing(ctx, a, choosing, named)
    const row = plainShownRowAt(ctx, named)
    // 開くコマンドを名乗らない行は、検索をやめて選ぶ（中身の代わりに出すビューが、選んだ行を読む）
    if (row) {
      if (row.def.open !== undefined) return runShownRowCommand(ctx, a, row.def.open, row.id)
      goTo(ctx, a, { id: row.id, holder: row.folder, holds: false })
      stopListing(ctx, a)
      return
    }
    const away = awayRowAt(ctx, named)
    if (away) return goTo(ctx, a, away)
    const target = opening(ctx, named)
    if (!target) return
    if (target.to === "folder") return goTo(ctx, a, { id: target.folder, holder: target.folder, holds: true })
    openFromLibrary(ctx, a, target)
  },
  when: ctx => choosingIn(ctx) === undefined || !ctx.contextMenuOpen,
  accepts: (ctx, named) =>
    choosingIn(ctx) !== undefined ||
    plainShownRowAt(ctx, named) !== undefined ||
    awayRowAt(ctx, named) !== undefined ||
    opening(ctx, named) !== undefined,
})

// 分割で開く: ブックとその中のページ・ワーカーブックを、呼ばれたスクリーンを起点に上下に分けて窓に出す（右クリックのメニューの「分割で開く」と Mod+Enter。窓が低ければ窓いっぱいに）
export const LIBRARY_ENTRY_OPEN_SPLIT = kit.defineScreenCommand({
  id: "library-entry-open-split",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Open split",
  run: (ctx, a, named: Named | undefined) => {
    const opens = splitOpening(ctx, named)
    if (opens === undefined) return
    openSplitFromLibrary(ctx, a, opens)
  },
  when: () => true,
  accepts: findsNamed(splitOpening),
})

// 参照元へ移動: 参照エントリ reference の指す先を、書庫から開くのと同じく窓に出す（指す先がゴミ箱・読めない物のフォルダに居れば出さない）
export const LIBRARY_REFERENCE_SOURCE = kit.defineScreenCommand({
  id: "library-reference-source",
  readsSubjects: libraryShownReadsOf,
  title: "Go to source",
  run: (ctx, a, { reference }: { reference: string }) => {
    const target = sourceOf(ctx, reference)
    if (target) openFromLibrary(ctx, a, target)
  },
  when: () => true,
  accepts: (ctx, { reference }) => sourceOf(ctx, reference) !== undefined,
})

// 参照エントリ reference の指す先を開く所（見えなければ・参照エントリを置くために選んでいる間は undefined）
function sourceOf(ctx: ScreenCommandContext, reference: string): OpenTo | undefined {
  if (choosingIn(ctx)) return undefined
  const ref = referenceEntryOf(ctx.folders, reference)
  if (ref?.kind !== "reference" || !inSight(ctx.folders, ref.of.id)) return undefined
  const target = openTargetOf(ctx.folders, { id: ref.of.id, kind: ref.of.kind, readable: true }, shownIn(ctx))
  return target === NOT_OPENED || target.to === "folder" ? undefined : target
}

export const LIBRARY_BOOK_NEW = kit.defineScreenCommand({
  id: "library-book-new",
  readsSubjects: libraryShownReadsOf,
  title: "New book…",
  performs: [BOOK_CREATE.id], // 開いたダイアログが行う
  run: (ctx, a, named: Named | undefined) => {
    const into = holder(ctx, named)
    if (into !== undefined) a.openDialog(LIBRARY_NEW_BOOK_DIALOG.id, { into })
  },
  // 作る先に作ってよいかを、名前を決める前に問う（名前は問うためだけの物）
  performsWith: (ctx, named) => {
    const into = holder(ctx, named)
    return into === undefined ? [] : [{ action: BOOK_CREATE.id, args: { title: ASKED_TITLE, into } }]
  },
  // 参照エントリを置くために選んでいる間は出さない（作ったブックが選べる行になり、すぐ置いてしまうため）
  when: ctx => choosingIn(ctx) === undefined,
  accepts: findsNamed(holder),
})

export const LIBRARY_FOLDER_NEW = kit.defineScreenCommand({
  id: "library-folder-new",
  readsSubjects: libraryShownReadsOf,
  title: "New folder…",
  performs: [FOLDER_CREATE.id], // 開いたダイアログが行う
  run: (ctx, a, named: Named | undefined) => {
    const into = holder(ctx, named)
    if (into !== undefined) a.openDialog(LIBRARY_NEW_FOLDER_DIALOG.id, { into })
  },
  performsWith: (ctx, named) => {
    const into = holder(ctx, named)
    return into === undefined ? [] : [{ action: FOLDER_CREATE.id, args: { title: ASKED_TITLE, into } }]
  },
  when: () => true,
  accepts: findsNamed(holder),
})

// 新しいページを作る先のフォルダ: エントリを受け取ったら、それが書庫ホーム・フォルダ・ブック・ブックの外のバインダのとき、その中。
// フォルダを受け取ったら（何も無い所のメニュー）、ボタンと同じ（holderForNewPage）
// バックヤードの中（システムフォルダの下に映したブックとその中）には作らない
const pageHolder = (ctx: ScreenCommandContext, named?: Named): string | undefined => {
  if (named && "folder" in named)
    return inBackyard(ctx.folders, named.folder)
      ? undefined
      : holderForNewPage(ctx.folders, createdIn(ctx.folders, named.folder))
  const entry = entryOf(ctx, named)
  if (entry !== undefined && isDeskRow(entry)) return holderForNewPage(ctx.folders, createdIn(ctx.folders, entry))
  return entry !== undefined && !inBackyard(ctx.folders, entry) && holderForNewPage(ctx.folders, entry) === entry
    ? entry
    : undefined
}

// ページのタイプの一覧のメニューを、右クリックのメニューを開いた位置 pressed に開く（位置を受け取らなければ開かない。選んだタイプのページを作るダイアログは、メニューの行が開く）
export const LIBRARY_PAGE_NEW = kit.defineScreenCommand({
  id: "library-page-new",
  readsSubjects: libraryShownReadsOf,
  title: "New page…",
  performs: [PAGE_CREATE.id], // メニューの行が開くダイアログが行う
  run: (ctx, a, named: Named | undefined) => {
    const folder = pageHolder(ctx, named)
    if (folder !== undefined && named?.pressed) a.openContextMenu(LIBRARY_ADD_PAGE_MENU, { folder }, named.pressed)
  },
  // 作るページのタイプは、まだ決まっていない
  performsWith: (ctx, named) => {
    const folder = pageHolder(ctx, named)
    return folder === undefined ? [] : [{ action: PAGE_CREATE.id, args: { folder, type: ANY_PAGE_TYPE } }]
  },
  when: () => true,
  accepts: findsNamed(pageHolder),
})

export const LIBRARY_ENTRY_RENAME = kit.defineScreenCommand({
  id: "library-entry-rename",
  readsSubjects: libraryShownReadsOf,
  title: "Rename…",
  performs: [ENTRY_RENAME.id], // 開いたダイアログが行う
  run: (ctx, a, named: Named | undefined) => {
    const entry = handled(ctx, renames, named)
    if (entry !== undefined) a.openDialog(LIBRARY_RENAME_DIALOG.id, { entry })
  },
  // 今の名前のままにするとして問う（名前の無い物は分からない）
  performsWith: (ctx, named) => {
    const entry = handled(ctx, renames, named)
    if (entry === undefined) return []
    const kind = placeOf(ctx.folders, entry)?.ref.kind
    const title =
      kind === undefined
        ? NO_NAME
        : kind === "page"
          ? ctx.pageTitle(entry)
          : (rowTitle(ctx.folders[entry], kind, namingOf(ctx.catalog, ctx.settings)) ?? NO_NAME)
    return title === NO_NAME ? "unknown" : [{ action: ENTRY_RENAME.id, args: { entry, title } }]
  },
  when: () => true,
  accepts: handlesNamed(renames),
})

// ロックを掛け外しするエントリ（ゴミ箱の外のブックかページ）の、今ロック中か（ブックとページのほかは undefined）
function lockedOf(ctx: ScreenCommandContext, entry: string): boolean | undefined {
  const kind = placedOutsideTrash(ctx.folders, entry)?.ref.kind
  if (kind === "book") {
    const book = ctx.folders[entry]
    return book?.folderRole === "book" ? book.locked === true : undefined
  }
  if (kind !== "page") return undefined
  const page = ctx.pageMeta(entry)
  return page === NO_PAGE ? undefined : page.locked === true
}

// ロックを掛ける（locked が false）か外す（true）エントリ: 扱うエントリのうち、今その状態のブックかページ
const lockSwitched = (ctx: ScreenCommandContext, named: Named | undefined, locked: boolean): string | undefined => {
  const entry = handled(ctx, () => true, named)
  return entry !== undefined && lockedOf(ctx, entry) === locked ? entry : undefined
}

// 書庫の行のロックを掛ける・外す（行の今の状態に合う方だけを出す）。断られたらトーストで知らせる
const lockCommand = (
  id: string,
  title: "Lock" | "Unlock",
  failed: "Could not lock" | "Could not unlock",
  action: typeof ENTRY_LOCK.id | typeof ENTRY_UNLOCK.id,
  locked: boolean,
) =>
  kit.defineScreenCommand({
    id,
    readsSubjects: libraryShownReadsOf,
    title,
    performs: [action],
    run: (ctx, a, named: Named | undefined) => {
      const entry = lockSwitched(ctx, named, locked)
      if (entry === undefined) return
      const done = a.perform(action, { entry })
      if (!done.ok) a.showToast({ kind: "warn", message: refusalMessage(ctx.catalog, done, kit.message(failed)) })
    },
    performsWith: (ctx, named) => {
      const entry = lockSwitched(ctx, named, locked)
      return entry === undefined ? [] : [{ action, args: { entry } }]
    },
    when: () => true,
    accepts: findsNamed((ctx, named) => lockSwitched(ctx, named, locked)),
  })

export const LIBRARY_ENTRY_LOCK = lockCommand("library-entry-lock", "Lock", "Could not lock", ENTRY_LOCK.id, false)
export const LIBRARY_ENTRY_UNLOCK = lockCommand(
  "library-entry-unlock",
  "Unlock",
  "Could not unlock",
  ENTRY_UNLOCK.id,
  true,
)

// 写す物: ブックかバインダの中か、書庫ホームかフォルダの直下に在るページ・バインダ・ブック（フォルダは写さない。読めない物のフォルダの中の物も写さない）
const duplicates: Handles = (folders, entry) => {
  const kind = placedOutsideBooks(folders, entry)?.ref.kind
  return placedInBook(folders, entry) || kind === "page" || kind === "binder" || kind === "book"
}

// 写すコマンドを出す物か: 写すエントリ（duplicates）で、ページ・バインダなら、そのタイプが複製を名乗る（duplicatesPages）とき。
// ブックは中のページを見ない（写せないページを持てば、押した時に断る）
const typeDuplicates = (ctx: ScreenCommandContext, entry: string): boolean => {
  const binder = ctx.folders[entry]
  if (binder?.folderRole === "binder") return duplicatesPages(ctx.catalog, binder.pageType)
  const page = ctx.pageMeta(entry)
  return page === NO_PAGE || duplicatesPages(ctx.catalog, page.type)
}

// 写す: ページ・バインダ・ブックを、すぐ後ろに番号付きの名前で写す。断られたらトーストで知らせる。ページ・バインダは、そのタイプが複製を名乗るときだけ出す
export const LIBRARY_ENTRY_DUPLICATE = kit.defineScreenCommand({
  id: "library-entry-duplicate",
  readsSubjects: libraryShownReadsOf,
  title: "Duplicate",
  performs: [ENTRY_DUPLICATE.id],
  run: (ctx, a, named: Named | undefined) => {
    const entry = handled(ctx, duplicates, named)
    if (entry === undefined) return
    const done = a.perform(ENTRY_DUPLICATE.id, { entry })
    if (!done.ok) a.showToast({ kind: "warn", message: duplicateRefusal(ctx.catalog, done) })
  },
  performsWith: (ctx, named) => {
    const entry = handled(ctx, duplicates, named)
    return entry === undefined ? [] : [{ action: ENTRY_DUPLICATE.id, args: { entry } }]
  },
  when: () => true,
  accepts: findsNamed((ctx, named) => {
    const entry = handled(ctx, duplicates, named)
    return entry !== undefined && typeDuplicates(ctx, entry) ? entry : undefined
  }),
})

// エントリ entry をゴミ箱に入れる。断られたらトーストで知らせる。行えたら、それを選んでいれば外す
function trash(ctx: ScreenCommandContext, a: CommandActions, entry: string): void {
  const done = a.perform(ENTRY_TRASH.id, { entry })
  if (done.ok) a.updatePluginState(LIBRARY_PICKED, now => (now === entry ? NO_STATE : now))
  else a.showToast({ kind: "warn", message: refusalMessage(ctx.catalog, done, kit.message("Could not move to trash")) })
}

// ゴミ箱に入れる: 書庫ホームかフォルダの直下の物。Delete キーからは、ブックやバインダの中の物なら、消す前に確かめるダイアログを開く（同じ範囲の同じキーは 1 つのコマンドにしか結べない。
// 名指した物（メニューの行）は直下の物だけ受け付け、キーの表示もこの行に出す）
export const LIBRARY_ENTRY_TRASH = kit.defineScreenCommand({
  id: "library-entry-trash",
  readsSubjects: libraryShownReadsOf,
  title: "Move to trash",
  performs: [ENTRY_TRASH.id, ENTRY_REMOVE.id, LIBRARY_REFERENCE_REMOVE.id], // 中の物は、開いたダイアログが entry-remove を行う
  run: (ctx, a, named: Named | undefined) => {
    // 映す行は、名乗った消すコマンドに任せる（確かめはそのコマンドが出す）
    const row = shownRowAt(ctx, named)
    if (row) return row.def.remove === undefined ? undefined : runShownRowCommand(ctx, a, row.def.remove, row.id)
    // 参照エントリの行は、確かめずに消す（Delete キーは、このコマンドにだけ結ぶ）
    const ref = referenceAt(ctx, entryOf(ctx, named))
    if (ref) return removeReferenceIn(ctx, a, ref)
    const trashed = handled(ctx, trashes, named)
    if (trashed !== undefined) return trash(ctx, a, trashed)
    const entry = handled(ctx, removes, named)
    if (entry !== undefined) a.openDialog(LIBRARY_REMOVE_DIALOG.id, { entry })
  },
  performsWith: (ctx, named) => {
    const ref = referenceAt(ctx, entryOf(ctx, named))
    if (ref) return [{ action: LIBRARY_REFERENCE_REMOVE.id, args: ref }]
    const trashed = handled(ctx, trashes, named)
    if (trashed !== undefined) return [{ action: ENTRY_TRASH.id, args: { entry: trashed } }]
    const entry = handled(ctx, removes, named)
    return entry === undefined ? [] : [{ action: ENTRY_REMOVE.id, args: { entry } }]
  },
  when: () => true,
  // 参照エントリはいつも（確かめずに消す）。ほかは、名指した物は直下の物だけ。キーからは中の物も（消す前に確かめる）
  accepts: (ctx, named) => {
    // 映す行は、名乗った消すコマンドを今押せるときだけ（行う人が消せなければ Delete を受けない）
    const row = shownRowAt(ctx, named)
    if (row) return row.def.remove !== undefined && enabledHereOf(ctx)(row.def.remove, { record: row.id })
    return (
      referenceAt(ctx, entryOf(ctx, named)) !== undefined ||
      handled(ctx, trashes, named) !== undefined ||
      (!(named && ("entry" in named || "folder" in named)) && handled(ctx, removes, named) !== undefined)
    )
  },
})

// 参照エントリ id と、それを置いたブック（id が参照エントリでなければ undefined）
function referenceAt(
  ctx: ScreenCommandContext,
  id: string | undefined,
): { book: string; reference: string } | undefined {
  const book = id === undefined ? undefined : bookOfReference(ctx.folders, id)
  return book && id !== undefined ? { book: book.id, reference: id } : undefined
}

// 参照エントリ at を、確かめずに消す。断られたらトーストで知らせる。行えたら、それを選んでいれば外す
function removeReferenceIn(
  ctx: ScreenCommandContext,
  a: CommandActions,
  at: { book: string; reference: string },
): void {
  const done = a.perform(LIBRARY_REFERENCE_REMOVE.id, at)
  if (done.ok) a.updatePluginState(LIBRARY_PICKED, now => (now === at.reference ? NO_STATE : now))
  else a.showToast({ kind: "warn", message: refusalMessage(ctx.catalog, done, kit.message("Could not delete")) })
}

// 参照エントリの行の右クリックの「削除」: 確かめずに消す（指す先は変わらない）
export const LIBRARY_REFERENCE_DELETE = kit.defineScreenCommand({
  id: "library-reference-delete",
  readsSubjects: libraryShownReadsOf,
  title: "Delete",
  performs: [LIBRARY_REFERENCE_REMOVE.id],
  run: (ctx, a, { reference }: { reference: string }) => {
    const at = referenceAt(ctx, reference)
    if (at) removeReferenceIn(ctx, a, at)
  },
  performsWith: (ctx, named?: { reference: string }) => {
    const at = referenceAt(ctx, named?.reference)
    return at ? [{ action: LIBRARY_REFERENCE_REMOVE.id, args: at }] : []
  },
  when: () => true,
})

// 消す: ブックやバインダの中の物を、確かめるダイアログを開いてから消す（ダイアログが entry-remove を行う）
export const LIBRARY_ENTRY_REMOVE = kit.defineScreenCommand({
  id: "library-entry-remove",
  readsSubjects: libraryShownReadsOf,
  title: "Delete…",
  performs: [ENTRY_REMOVE.id], // 開いたダイアログが行う
  run: (ctx, a, named: Named | undefined) => {
    const entry = handled(ctx, removes, named)
    if (entry !== undefined) a.openDialog(LIBRARY_REMOVE_DIALOG.id, { entry })
  },
  performsWith: (ctx, named) => {
    const entry = handled(ctx, removes, named)
    return entry === undefined ? [] : [{ action: ENTRY_REMOVE.id, args: { entry } }]
  },
  when: () => true,
  accepts: handlesNamed(removes),
})

// 動かす（ドラッグで落としたとき）: エントリ entry を、落とす先 to（フォルダの index 番目か、ゴミ箱）へ。how は、先に同じ名前の物が在るときに利用者が選んだ手
// （"number" は番号を付ける。replaces は、消えると確かめた物を上書きする）。断られたらトーストで知らせる。選んでいた行が、開いているフォルダから出たら、選ぶのを外す
type Moving = { entry: string; to: Drop; how?: "number" | { replaces: string } }
export const LIBRARY_ENTRY_MOVE = kit.defineScreenCommand({
  id: "library-entry-move",
  readsSubjects: libraryShownReadsOf,
  title: "Move",
  performs: [ENTRY_MOVE.id, ENTRY_MOVE_OVER.id, ENTRY_TRASH.id],
  run: (ctx, a, { entry, to, how }: Moving) => {
    if (to.to === "trash") return trash(ctx, a, entry)
    const { into, index } = to
    const done =
      typeof how === "object"
        ? a.perform(ENTRY_MOVE_OVER.id, { entry, into, index, replaces: how.replaces })
        : a.perform(ENTRY_MOVE.id, { entry, into, index, onConflict: how ?? "refuse" })
    if (!done.ok)
      return a.showToast({ kind: "warn", message: refusalMessage(ctx.catalog, done, kit.message("Could not move")) })
    if (into !== openedIn(ctx)) a.updatePluginState(LIBRARY_PICKED, now => (now === entry ? NO_STATE : now))
  },
  // 引数を受け取らずに問われたら（押す前のボタンなど）、分からない
  performsWith: (_ctx, moving?: Moving) => {
    if (!moving) return "unknown"
    const { entry, to, how } = moving
    if (to.to === "trash") return [{ action: ENTRY_TRASH.id, args: { entry } }]
    const { into, index } = to
    return typeof how === "object"
      ? [{ action: ENTRY_MOVE_OVER.id, args: { entry, into, index, replaces: how.replaces } }]
      : [{ action: ENTRY_MOVE.id, args: { entry, into, index, onConflict: how ?? "refuse" } }]
  },
  when: () => true,
})

// ツリーの行 row へ移る（開くフォルダ・選ぶ行・中を出すフォルダは、ビューが行を押したときと同じに決める）。フォルダの中へ入るなら、検索をやめる（中身の一覧にその中身を出す）
function goTo(
  ctx: ScreenCommandContext,
  a: CommandActions,
  row: Pick<TreeRow, "id" | "holder" | "holds"> | undefined,
): void {
  if (!row) return
  const now = ctx.pluginState(LIBRARY_UNFOLDED)
  const next = arrivedAt(ctx.folders, row, now, shownIn(ctx))
  if (next.folder !== openedIn(ctx)) a.updatePluginState(LIBRARY_FOLDER, () => next.folder)
  a.updatePluginState(LIBRARY_PICKED, () => (next.picked === undefined ? NO_STATE : next.picked))
  if (next.unfolded !== now) a.updatePluginState(LIBRARY_UNFOLDED, () => next.unfolded)
  if (row.holds) stopListing(ctx, a)
}

// 呼ばれた場所の書庫の画面のツリー: 出ている行 rows と、今いる行の位置 i（出ていなければ -1）と、中を出しているフォルダ unfolded
function treeAt(ctx: ScreenCommandContext) {
  const unfolded = ctx.pluginState(LIBRARY_UNFOLDED)
  const shown = shownIn(ctx)
  const rows = treeRowsOf(ctx.folders, unfolded, unreadableShownIn(ctx.catalog, ctx.settings), shown)
  const at = treeCurrentOf(ctx.folders, openedIn(ctx), pickedIn(ctx), shown)
  return { rows, unfolded, i: rows.findIndex(r => r.id === at) }
}

// ツリーで、上・下の行へ移る
export const LIBRARY_TREE_MOVE = kit.defineScreenCommand({
  id: "library-tree-move",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Move in the tree",
  run: (ctx, a, { to }: { to: "up" | "down" }) => {
    const { rows, i } = treeAt(ctx)
    goTo(ctx, a, rows[to === "down" ? i + 1 : i - 1])
  },
  when: () => true,
})

// ツリーで、中を出している行なら中をしまい、ほかは、それを持つフォルダの行へ移る
export const LIBRARY_TREE_FOLD_OR_PARENT = kit.defineScreenCommand({
  id: "library-tree-fold-or-parent",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Fold or go to the parent",
  run: (ctx, a) => {
    const { rows, unfolded, i } = treeAt(ctx)
    const row = rows[i]
    if (!row) return
    if (row.unfolded === true) a.updatePluginState(LIBRARY_UNFOLDED, () => unfolded.filter(id => id !== row.id))
    else if (row.holder !== row.id)
      goTo(
        ctx,
        a,
        rows.find(r => r.id === row.holder),
      )
  },
  when: () => true,
})

// ツリーで、中をしまっている行なら中を出し、中を出している行なら、その下の行へ移る
export const LIBRARY_TREE_UNFOLD_OR_NEXT = kit.defineScreenCommand({
  id: "library-tree-unfold-or-next",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Unfold or go inside",
  run: (ctx, a) => {
    const { rows, unfolded, i } = treeAt(ctx)
    const row = rows[i]
    if (!row) return
    if (row.unfolded === false) a.updatePluginState(LIBRARY_UNFOLDED, () => [...unfolded, row.id])
    else if (row.unfolded === true && rows[i + 1]?.holder === row.id) goTo(ctx, a, rows[i + 1])
  },
  when: () => true,
})

// 中身の一覧で、選んでいる行の前・次の行か、上・下の段の行を選ぶ（選んでいなければ、最初の行）。行の順はビューと同じ contentIdsOf、段の列の数は、ビューが測った LIBRARY_COLUMNS
export const LIBRARY_PICK_MOVE = kit.defineScreenCommand({
  id: "library-pick-move",
  shownToVisitors: true,
  readsSubjects: libraryShownReadsOf,
  title: "Pick the neighbour",
  run: (ctx, a, { to }: { to: PickTo }) => {
    const ids = contentIdsOf(ctx.folders, unreadableItemsIn(ctx), contentsIn(ctx), shownIn(ctx))
    const picked = pickedIn(ctx)
    const i = picked === undefined ? -1 : ids.indexOf(picked)
    const next = i < 0 ? ids[0] : ids[pickedAfter(to, i, ids.length, ctx.pluginState(LIBRARY_COLUMNS))]
    if (next !== undefined) a.updatePluginState(LIBRARY_PICKED, () => next)
  },
  when: () => true,
})

type PickTo = "previous" | "next" | "up" | "down"

// 行 count 個を columns 列で並べたとき、i 番目の行から to へ動いた先の番号（範囲の外なら、無い番号のまま返す）。
// 下の段が短くて真下に行が無いときは、下の段の最後の行
function pickedAfter(to: PickTo, i: number, count: number, columns: number): number {
  if (to === "previous") return i - 1
  if (to === "next") return i + 1
  if (to === "up") return i - columns
  const below = i + columns
  const lastRow = Math.floor((count - 1) / columns)
  return below < count || Math.floor(i / columns) === lastRow ? below : count - 1
}
