// 書庫の画面で行を開く: 開いている物の書庫の画面の上の置き場所・パンくずの名前・行を開いたときの行き先・ブックスクリーンに開くブックとページ

import { inBackyard, rowsWithin } from "../../../core/entries"
import { type Naming, titleOf } from "../../../core/entry-titles"
import { type Folder, type Folders, TRASH_ID } from "../../../core/folders"
import { atOutsidePagePlace, foldersOver, inTrash } from "../../../core/folders-tree"
import type { MatomezuState } from "../../../store/state"
import { type LibraryRow, NO_TITLE } from "./library-rows"
import { bookOfReference } from "./reference-entries"
import { inShownBackyard, type LibraryShown, NOTHING_SHOWN, shownOver } from "./shown-rows"
import { pathTo } from "./tree"
import { deskBookRowId, deskPlaceOf, deskRowId, deskTitleOf, GONE, isDeskRow } from "./workdesk-rows"

// ブックの外のページ page を入れている、ブックの外のバインダの行（page がバインダに直に入っていて、そのバインダがブックにもゴミ箱にも入っていないとき。ほかは undefined）
function outsideBinderOver(folders: Folders, page: string): Folder | undefined {
  const [near, ...above] = foldersOver(folders, page)
  if (near?.folderRole !== "binder" || folders[page] !== undefined || inTrash(folders, page)) return undefined
  return above.some(f => f.folderRole === "book") ? undefined : near
}

// 開いている物 entry（ブック・ブックの外のバインダ・ブックの外のページ）の、書庫の画面の上の置き場所: 中身の一覧に出すフォルダ folder（作業机とその下の行の id も）、
// そこで選ぶ行 picked、パンくず path（folder までの id の列）。ブックの外のバインダの中のページは、そのバインダの行。
// ワーカーブックは、それを映している作業机（shownOf が出す。2 つあれば先頭）の下のブックの行。システムフォルダの下に映すバックヤードの中の物は、そのシステムフォルダの下に在るとして。
// どこにも映っていないバックヤードの中の物・ゴミ箱の中の物・書庫の表に無い物は NO_LIBRARY_PLACE
export interface LibraryPlace {
  folder: string
  picked: string
  path: readonly string[]
}
export const NO_LIBRARY_PLACE = "none"

export function entryPlaceOf(
  folders: Folders,
  entry: string,
  shownOf: () => LibraryShown,
): LibraryPlace | typeof NO_LIBRARY_PLACE {
  // 映す物はバックヤードの中にあるので、映す物はバックヤードの中の物のときだけ出す
  const shown = inBackyard(folders, entry) ? shownOf() : NOTHING_SHOWN
  const desk = shown.desks.find(d => d.book === entry || d.own === entry || d.admin === entry)
  if (desk !== undefined) {
    const folder = deskRowId(desk.room)
    const picked = deskBookRowId(desk.room, desk.book === entry ? "work" : desk.own === entry ? "own" : "admin")
    return { folder, picked, path: pathTo(folders, folder, shown) }
  }
  if ((inBackyard(folders, entry) && !inShownBackyard(folders, entry, shown)) || inTrash(folders, entry))
    return NO_LIBRARY_PLACE
  const row =
    folders[entry] !== undefined || atOutsidePagePlace(folders, entry) ? entry : outsideBinderOver(folders, entry)?.id
  const holder = row === undefined ? undefined : shownOver(folders, row, shown)[0]
  if (row === undefined || holder === undefined) return NO_LIBRARY_PLACE
  return { folder: holder.id, picked: row, path: pathTo(folders, holder.id, shown) }
}

// パンくずのフォルダ id の名前（作業机とその下の行も。名前を持たない物・無い物は NO_TITLE）
export const folderTitleOf = (s: MatomezuState, id: string, naming: Naming, shown: LibraryShown): string =>
  (isDeskRow(id)
    ? deskTitleOf(shown.desks, s.folders, id, real => titleOf(s, s.folders[real] ? "folder" : "page", real, naming))
    : titleOf(s, "folder", id, naming)) ?? NO_TITLE

// 行を開いたとき（2 回押し）の行き先: フォルダは中へ入る、ブックとその中のページ・バインダはブックを窓に出す、ブックの外のページはそのページを、
// ブックの外のバインダはそのバインダを（中のページの行なら、そのページで）窓に出す。ゴミ箱の中の物・読めない物は開かない（NOT_OPENED）
export type OpenTarget =
  | { to: "folder"; folder: string }
  | { to: "book"; book: string; page?: string; binder?: string; reference?: string }
  | { to: "page"; page: string }
  | { to: "binder"; binder: string; page?: string }
  | typeof NOT_OPENED
export const NOT_OPENED = "not-opened"

// 作業机とその下の行: 作業机は中へ入る、ワーカーブックとその中の物は実の物で開く（実のブックがまだ無ければ開かない）
export function openTargetOf(
  folders: Folders,
  row: Pick<LibraryRow, "id" | "kind" | "readable">,
  shown: LibraryShown,
): OpenTarget {
  const place = deskPlaceOf(shown.desks, folders, row.id)
  if (place !== undefined) {
    if (place === GONE) return NOT_OPENED
    if (place.at === "desk") return { to: "folder", folder: place.id }
    return place.real === undefined ? NOT_OPENED : openTargetOf(folders, { ...row, id: place.real }, shown)
  }
  if (row.kind === "reference") {
    const book = bookOfReference(folders, row.id)
    return book && !inTrash(folders, book.id) ? { to: "book", book: book.id, reference: row.id } : NOT_OPENED
  }
  if (!row.readable || row.id === TRASH_ID || inTrash(folders, row.id)) return NOT_OPENED
  if (row.kind === "folder") return { to: "folder", folder: row.id }
  if (row.kind === "book") return { to: "book", book: row.id }
  const book = foldersOver(folders, row.id).find(f => f.folderRole === "book")
  if (book)
    return row.kind === "page"
      ? { to: "book", book: book.id, page: row.id }
      : { to: "book", book: book.id, binder: row.id }
  if (row.kind === "binder") return { to: "binder", binder: row.id }
  if (row.kind !== "page") return NOT_OPENED
  if (atOutsidePagePlace(folders, row.id)) return { to: "page", page: row.id }
  const binder = outsideBinderOver(folders, row.id)
  return binder ? { to: "binder", binder: binder.id, page: row.id } : NOT_OPENED
}

// 行を開くと出すブックと、そのページ
export interface BookOpened {
  book: string
  page?: string // 開くページ（参照エントリの行なら、その参照エントリ。showBook）
}

// 書庫の行 row を、ブックスクリーンに開くなら、開くブックとページか参照エントリ（ページの無いブック・バインダ・ブックの外の物・フォルダは undefined）。
// ワーカーブックの行は、実のブックで開く（ページが在るときだけ）
export function bookOpenedFrom(
  folders: Folders,
  row: Pick<LibraryRow, "id" | "kind" | "readable">,
  shown: LibraryShown,
): BookOpened | undefined {
  const pagesIn = (book: string) => rowsWithin(folders, book).pages.length
  if (isDeskRow(row.id)) {
    const place = deskPlaceOf(shown.desks, folders, row.id)
    if (place === undefined || place === GONE || place.at !== "book" || place.real === undefined) return undefined
    return pagesIn(place.real) > 0 ? { book: place.real } : undefined
  }
  const target = openTargetOf(folders, row, shown)
  if (target === NOT_OPENED || target.to !== "book" || target.binder !== undefined) return undefined
  if (target.reference !== undefined) return { book: target.book, page: target.reference }
  if (target.page !== undefined) return { book: target.book, page: target.page }
  return pagesIn(target.book) > 0 ? { book: target.book } : undefined
}
