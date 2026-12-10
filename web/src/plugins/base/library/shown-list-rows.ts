// 映す行の一覧（ShownRowsList）の行: システムフォルダの映す行を、書庫の検索の結果と同じ形（行・それを持つフォルダ・置き場所）にした物。
// 書庫のエントリを指す行は、その物の行（id もその物。ツリーで今いる行と同じ id になる）で、置き場所はその物を入れているフォルダ。
// ゴミ箱の中の物は薄い行、書庫に無い物（読めない物のフォルダへ移った物など）は読めない行で、それを持つフォルダは読めない物のフォルダ
import { placeOf } from "../../../core/entries"
import type { Naming } from "../../../core/entry-titles"
import { titleOf } from "../../../core/entry-titles"
import { HOME_ID, type Library, UNREADABLE_ID } from "../../../core/folders"
import { foldersOver, inTrash } from "../../../core/folders-tree"
import { NO_TITLE, NO_TYPE, rowOf } from "./library-rows"
import type { FoundRow } from "./search"
import type { ShownRow } from "./shown-row-defs"
import type { LibraryShown } from "./shown-rows"
import { systemFolderIdOf } from "./system-folders"

// 一覧の行 1 つ: 検索の結果の行と、置き場所のフォルダ（書庫ホームの下から持つフォルダまで。名前はシステムフォルダなら描くときに決める）と、元の映す行の id（持ち主のコマンドに渡す）
export interface ShownListRow extends FoundRow {
  path: readonly { id: string; title: string }[]
  shownRow: string
}

const NONE: readonly ShownListRow[] = []

// システムフォルダの印 mark の映す行の一覧の行（並べる順。システムフォルダが無ければ空）
export function shownListRowsOf(
  library: Library,
  mark: string,
  naming: Naming,
  shown: LibraryShown,
): readonly ShownListRow[] {
  const folder = systemFolderIdOf(library.folders, mark)
  const rows = folder === undefined ? undefined : shown.rows.get(mark)
  if (folder === undefined || rows === undefined || rows.length === 0) return NONE
  return rows.map(r => (r.entry === undefined ? plainRowOf(r, folder) : entryRowOf(library, r, r.entry, naming)))
}

const plainRowOf = (r: ShownRow, folder: string): ShownListRow => ({
  kind: "shownRow",
  id: r.id,
  title: r.title,
  type: r.type ?? NO_TYPE,
  readable: true,
  locked: false,
  holder: folder,
  place: [],
  path: [],
  shownRow: r.id,
})

function entryRowOf(library: Library, r: ShownRow, entry: string, naming: Naming): ShownListRow {
  const place = placeOf(library.folders, entry)
  if (place === undefined)
    return {
      kind: "shownRow",
      id: entry,
      title: NO_TITLE,
      type: NO_TYPE,
      readable: false,
      locked: false,
      away: true,
      holder: UNREADABLE_ID,
      place: [],
      path: [],
      shownRow: r.id,
    }
  const over = foldersOver(library.folders, entry)
    .filter(f => f.id !== HOME_ID)
    .reverse()
    .map(f => ({ id: f.id, title: titleOf(library, "folder", f.id, naming) ?? NO_TITLE }))
  return {
    ...rowOf(library, place.ref, naming),
    ...(inTrash(library.folders, entry) ? { away: true as const } : {}),
    holder: place.holder.id,
    place: over.map(f => f.title),
    path: over,
    shownRow: r.id,
  }
}
