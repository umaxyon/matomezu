// 書庫のエントリを、フォルダに置く（書庫のいくつもの所が使う）。置けるか・持てる種類かは core の決まりで見る

import { shownLineupOf } from "../../../core/book"
import { canHold, inBackyard, type MoveRefusal, placeOf } from "../../../core/entries"
import type { AnyEntryRef, Folder, Library, Pages } from "../../../core/folders"
import { inTrash } from "../../../core/folders-tree"

// 動かした結果 v が、動かせない訳か
export const isMoveRefusal = <T extends object>(v: T | MoveRefusal): v is MoveRefusal => typeof v === "string"

// 書庫 library の、フォルダ puts を置き換えた（無ければ足した）書庫
export const withFolders = (library: Library, puts: Readonly<Record<string, Folder>>): Library => ({
  pages: library.pages,
  folders: { ...library.folders, ...puts },
})

// どのフォルダにも入っていないエントリ ref（行は書庫にもう在る）を、フォルダ into の index 番目（見せる並びで数える。隠しページは数えない。言わなければ末尾）に置いた書庫。
// もうどこかに入っている（no-entry）・先のフォルダが無い（no-folder）・先がゴミ箱かその中（in-trash）・先のフォルダが持てない種類（kind）・index が末尾より先（past-end）なら、その訳
export function placedEntry(library: Library, ref: AnyEntryRef, into: string, index?: number): Library | MoveRefusal {
  const { folders } = library
  if (placeOf(folders, ref.id)) return "no-entry"
  const to = folders[into]
  if (!to) return "no-folder"
  if (to.folderRole === "trash" || inTrash(folders, into)) return "in-trash"
  if (inBackyard(folders, into)) return "in-backyard"
  if (!canHold(to, ref.kind)) return "kind"
  const at = index === undefined ? to.lineup.length : lineupIndexOf(to.lineup, index, library.pages)
  if (at === undefined) return "past-end"
  const placed = { kind: ref.kind, id: ref.id } as AnyEntryRef
  return withFolders(library, {
    [to.id]: { ...to, lineup: [...to.lineup.slice(0, at), placed, ...to.lineup.slice(at)] } as Folder,
  })
}

// 並び lineup（書庫のフォルダの並び）の id の物の、見せる並び（隠しページを除く。ページの表 pages で引く）での位置（placedEntry の index に渡す値。無ければ undefined）
export function shownIndexOf(lineup: readonly { readonly id: string }[], id: string, pages: Pages): number | undefined {
  const at = shownLineupOf({ lineup }, pages).lineup.findIndex(r => r.id === id)
  return at < 0 ? undefined : at
}

// 並び lineup（書庫のフォルダの並び）で、見せる並び（隠しページを除く。ページの表 pages で引く）で数えた index を、lineup の位置に直した物:
// 見せる並びの index 番目の物の lineup の位置（見せる並びの長さなら lineup の末尾。越えれば undefined）。AI と画面が見せる並びで数えた位置を、並びに入れるのに使う
export function lineupIndexOf(
  lineup: readonly { readonly id: string }[],
  index: number,
  pages: Pages,
): number | undefined {
  const shown = shownLineupOf({ lineup }, pages).lineup
  if (index > shown.length) return undefined
  const at = shown[index]
  return at === undefined ? lineup.length : lineup.findIndex(r => r.id === at.id)
}
