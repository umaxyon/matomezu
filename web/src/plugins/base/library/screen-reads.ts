// 書庫の画面のコマンドが、呼ばれた場所の書庫の画面（ctx）から読む値: 開いているフォルダ・選んでいる行・コマンドが扱う行（受け取った物か、選んでいる物か、ツリーで今いる行）と、
// 行ごとの扱い（名前を変える・ゴミ箱に入れる・消す・開く・選ぶ）の決め方。コマンドのファイル（open-commands・entry-commands・tree-arrows・tree-goto）が読む

import { NO_PAGE } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import { NO_STATE } from "../../../core/def/plugin-state"
import { inBackyard, placeOf } from "../../../core/entries"
import { type Folders, UNREADABLE_ID } from "../../../core/folders"
import { inTrash, isKeptSystemFolder, systemFolderOf } from "../../../core/folders-tree"
import type { Point } from "../../../core/geom"
import {
  type CommandActions,
  catalogHiddenIn,
  inVisitorWindow,
  type ScreenCommandContext,
} from "../../../store/commands/def"
import { duplicatesPages } from "../pages/page-duplicate"
import { workdesksOf } from "../participant/workdesks"
import { type Choosing, chooseLookOf } from "./choosing"
import {
  holderForNew,
  holderForNewPage,
  holdsEntries,
  placedOutsideBooks,
  placedOutsideTrash,
  removesInside,
} from "./entries"
import type { RowKind } from "./library-rows"
import { opensBeside } from "./open-from"
import { type BookOpened, bookOpenedFrom, NOT_OPENED, type OpenTarget, openTargetOf } from "./open-target"
import { bookOfReference } from "./reference-entries"
import { choosingIn } from "./screen"
import { entryOfRow, rowFolderOf, type ShownRowsDef, shownRowsDefsOf, shownRowsOf } from "./shown-row-defs"
import { type LibraryShown, libraryShownFrom } from "./shown-rows"
import { LIBRARY_FOLDER, LIBRARY_FOUND_PICKED, LIBRARY_LIST_KEPT, LIBRARY_PICKED, LIBRARY_QUERY } from "./state"
import { systemFolderIdOf } from "./system-folders"
import { openedFolderOf, shownFolderOf, type TreeRow, treeCurrentOf } from "./tree"
import { createdIn, isDeskRow, realOf } from "./workdesk-rows"

// コマンドが受け取る物: エントリ entry か、フォルダ folder（何も無い所のメニューから）か、ツリーで今いる行（at）。
// 書庫の右クリックのメニューが受け取る物も、この形（pressed は、メニューを開いた画面の位置。続けてメニューを開くコマンドが使う）
export type Named = ({ entry: string } | { folder: string } | { at: "tree" } | { at: "found" }) & { pressed?: Point }

// フォルダの下に映す物: 作業机と映す行（コマンドは readsSubjects に libraryShownReadsOf を書き、その種類を読む）と、システムフォルダの下に映すバックヤード
export const shownIn = (ctx: ScreenCommandContext): LibraryShown =>
  libraryShownFrom(
    ctx.catalog,
    workdesksOf(ctx.catalog, ctx.read, ctx.folders),
    shownRowsOf(ctx.catalog, ctx.read, catalogHiddenIn(ctx)),
    inVisitorWindow(ctx),
  )

export const openedIn = (ctx: ScreenCommandContext): string =>
  openedFolderOf(ctx.folders, ctx.pluginState(LIBRARY_FOLDER), shownIn(ctx))

// 呼ばれた場所の書庫の画面で、中身の一覧に出しているフォルダ（映す行の一覧を出したままなら、そのシステムフォルダ）
export function contentsIn(ctx: ScreenCommandContext): string {
  const listed = ctx.pluginState(LIBRARY_LIST_KEPT)
  return shownFolderOf(
    ctx.folders,
    ctx.pluginState(LIBRARY_FOLDER),
    listed === NO_STATE ? undefined : listed,
    shownIn(ctx),
  )
}

// 検索と、映す行の一覧を出したままにするのをやめる（中身の一覧に、開いているフォルダの中身を出す）
export function stopListing(ctx: ScreenCommandContext, a: CommandActions): void {
  if (ctx.pluginState(LIBRARY_QUERY) !== NO_STATE) a.resetPluginState(LIBRARY_QUERY)
  if (ctx.pluginState(LIBRARY_LIST_KEPT) !== NO_STATE) a.resetPluginState(LIBRARY_LIST_KEPT)
}

// 呼ばれた場所の書庫の画面で選んでいる行の id（選んでいなければ undefined）
export function pickedIn(ctx: ScreenCommandContext): string | undefined {
  const picked = ctx.pluginState(LIBRARY_PICKED)
  return picked === NO_STATE ? undefined : picked
}

// コマンドが扱うエントリ: 受け取ったエントリ・フォルダ。ツリーからなら、ツリーで今いる行。検索の結果からなら、そこで選んでいる行（無ければツリーで今いる行）。何も受け取らなければ、呼ばれた場所の書庫の画面で選んでいる行（無ければ、扱う物は無い）
export function entryOf(ctx: ScreenCommandContext, named?: Named): string | undefined {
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
export type Handles = (folders: Folders, entry: string, catalog: CoreCatalog) => unknown
// バックヤードの中の物（システムフォルダの下に映したブックとその中の物）は、どれも扱わない（開くだけ）
export const handled = (ctx: ScreenCommandContext, handles: Handles, named?: Named): string | undefined => {
  const entry = named && "folder" in named ? undefined : entryOf(ctx, named)
  return entry !== undefined && !inBackyard(ctx.folders, entry) && handles(ctx.folders, entry, ctx.catalog)
    ? entry
    : undefined
}

// 名前を変える物: ゴミ箱の外のどこかに在る物（システムフォルダは名前を変えられない）
export const renames: Handles = (folders, entry) =>
  placedOutsideTrash(folders, entry) !== undefined && systemFolderOf(folders[entry]) === undefined
// ゴミ箱に入れる物: 書庫ホームかフォルダの直下に在る物（システムフォルダは、定義が機能台帳に無い間だけ）
export const trashes: Handles = (folders, entry, catalog) =>
  placedOutsideBooks(folders, entry) !== undefined && !isKeptSystemFolder(folders, entry, catalog.systemFolders)

// 消す物: ブックやバインダの中に在る物（removesInside。直下の物はゴミ箱に入れる）
export const removes: Handles = (folders, entry) => removesInside(folders, entry)

// 呼ぶ引数で出すか（accepts）: 名指した物から found が扱う物を見つけるときだけ
export const findsNamed =
  (found: (ctx: ScreenCommandContext, named: Named | undefined) => unknown) =>
  (ctx: ScreenCommandContext, named: Named | undefined): boolean =>
    found(ctx, named) !== undefined
export const handlesNamed = (handles: Handles) => findsNamed((ctx, named) => handled(ctx, handles, named))

// 新しいブック・フォルダを作る先のフォルダ: エントリを受け取ったら、それが書庫ホームかフォルダのとき、その中。
// フォルダを受け取ったら（何も無い所のメニュー）、ボタンと同じに、それがブック・バインダなら、それを入れているフォルダ。
// 作業机とその下の行なら、ボタンと同じにワークルームのフォルダ（作れないので、認可ステップに止められる）
// バックヤードの中（システムフォルダの下に映したブックとその中）には作らない
export const holder = (ctx: ScreenCommandContext, named?: Named): string | undefined => {
  if (named && "folder" in named)
    return inBackyard(ctx.folders, named.folder)
      ? undefined
      : holderForNew(ctx.folders, createdIn(ctx.folders, named.folder))
  const entry = entryOf(ctx, named)
  if (entry !== undefined && isDeskRow(entry)) return holderForNew(ctx.folders, createdIn(ctx.folders, entry))
  return entry !== undefined && !inBackyard(ctx.folders, entry) && holdsEntries(ctx.folders, entry) ? entry : undefined
}

// 扱う行が、システムフォルダの下に映す行なら、その行の id と、行を映すシステムフォルダの行の id と名乗り（shown-row-defs.ts。ほかの行なら undefined）
export function shownRowAt(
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
export function plainShownRowAt(ctx: ScreenCommandContext, named?: Named): ReturnType<typeof shownRowAt> {
  const row = shownRowAt(ctx, named)
  return row === undefined || entryOfRow(shownIn(ctx).rows, row.id) !== undefined ? undefined : row
}

// 扱う行が、ゴミ箱か読めない物のフォルダの中の物を指す映す行なら、ツリーで移る先（その物。表に無い物は、読めない物のフォルダ）
export function awayRowAt(
  ctx: ScreenCommandContext,
  named?: Named,
): Pick<TreeRow, "id" | "holder" | "holds"> | undefined {
  const row = shownRowAt(ctx, named)
  const entry = row === undefined ? undefined : entryOfRow(shownIn(ctx).rows, row.id)
  if (entry === undefined) return undefined
  const place = placeOf(ctx.folders, entry)
  if (place === undefined) return { id: UNREADABLE_ID, holder: UNREADABLE_ID, holds: true }
  return inTrash(ctx.folders, entry) ? { id: entry, holder: place.holder.id, holds: false } : undefined
}

// 開く行（行の id・種類・読めるか）。作業机とその下の行は、実の物の種類で開く（作業机・実の物が無い行は、フォルダとして）
export function openedRow(ctx: ScreenCommandContext, named?: Named) {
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
export function opening(ctx: ScreenCommandContext, named?: Named): Exclude<OpenTarget, typeof NOT_OPENED> | undefined {
  const found = openedRow(ctx, named)
  if (found === undefined) return undefined
  const target = openTargetOf(ctx.folders, found.row, found.shown)
  return target === NOT_OPENED ? undefined : target
}

// 分割で開くブックとページ（ブックスクリーンに開く行だけ。「画面を分割」で出した書庫のスクリーンでは開かない: 開く先が上の段に決まっている。参照エントリを置くために選んでいる間も開かない）
export function splitOpening(ctx: ScreenCommandContext, named?: Named): BookOpened | undefined {
  if (opensBeside(ctx) || choosingIn(ctx)) return undefined
  const found = openedRow(ctx, named)
  return found === undefined ? undefined : bookOpenedFrom(ctx.folders, found.row, found.shown)
}

// 選んでいる物 choosing での、扱う行の扱い（chooseLookOf。行が無ければ undefined）
export function lookIn(ctx: ScreenCommandContext, choosing: Choosing, named?: Named) {
  const entry = named && "folder" in named ? undefined : entryOf(ctx, named)
  return entry === undefined
    ? undefined
    : chooseLookOf(ctx.folders, choosing, entry, shownIn(ctx), typeIn(ctx), type => duplicatesPages(ctx.catalog, type))
}

// ページ id のタイプを引く口（読めないページは undefined）
export const typeIn =
  (ctx: ScreenCommandContext) =>
  (page: string): string | undefined => {
    const meta = ctx.pageMeta(page)
    return meta === NO_PAGE ? undefined : meta.type
  }

// 選んでいる物 choosing で、扱う行を選んだときの物（選べない行なら undefined）
export const chosenIn = (ctx: ScreenCommandContext, choosing: Choosing, named?: Named) =>
  lookIn(ctx, choosing, named)?.chosen

// 新しいページを作る先のフォルダ: エントリを受け取ったら、それが書庫ホーム・フォルダ・ブック・ブックの外のバインダのとき、その中。
// フォルダを受け取ったら（何も無い所のメニュー）、ボタンと同じ（holderForNewPage）
// バックヤードの中（システムフォルダの下に映したブックとその中）には作らない
export const pageHolder = (ctx: ScreenCommandContext, named?: Named): string | undefined => {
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
