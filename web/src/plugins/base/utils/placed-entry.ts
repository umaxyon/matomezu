// 書庫のエントリを、フォルダに置く（書庫のいくつもの所が使う）。置けるか・持てる種類かは core の決まりで見る

import { canHold, inBackyard, type MoveRefusal, placeOf } from "../../../core/entries"
import type { AnyEntryRef, Folder, Library } from "../../../core/folders"
import { inTrash } from "../../../core/folders-tree"

// 動かした結果 v が、動かせない訳か
export const isMoveRefusal = <T extends object>(v: T | MoveRefusal): v is MoveRefusal => typeof v === "string"

// 書庫 library の、フォルダ puts を置き換えた（無ければ足した）書庫
export const withFolders = (library: Library, puts: Readonly<Record<string, Folder>>): Library => ({
  pages: library.pages,
  folders: { ...library.folders, ...puts },
})

// どのフォルダにも入っていないエントリ ref（行は書庫にもう在る）を、フォルダ into の index 番目（言わなければ末尾）に置いた書庫。
// もうどこかに入っている（no-entry）・先のフォルダが無い（no-folder）・先がゴミ箱かその中（in-trash）・先がバックヤードの中（in-backyard）・先のフォルダが持てない種類（kind）・index が末尾より先（past-end）なら、その訳
export function placedEntry(library: Library, ref: AnyEntryRef, into: string, index?: number): Library | MoveRefusal {
  const { folders } = library
  if (placeOf(folders, ref.id)) return "no-entry"
  const to = folders[into]
  if (!to) return "no-folder"
  if (to.folderRole === "trash" || inTrash(folders, into)) return "in-trash"
  if (inBackyard(folders, into)) return "in-backyard"
  if (!canHold(to, ref.kind)) return "kind"
  const at = index ?? to.lineup.length
  if (at > to.lineup.length) return "past-end"
  const placed = { kind: ref.kind, id: ref.id } as AnyEntryRef
  return withFolders(library, {
    [to.id]: { ...to, lineup: [...to.lineup.slice(0, at), placed, ...to.lineup.slice(at)] } as Folder,
  })
}
