// 書庫のエントリの種類と、どこに在るか（ほかのプラグインが、エントリを指すレコードを作るときに見る）
import { type EntryKind, inBackyard, placeOf } from "../../../core/entries"
import type { Folders } from "../../../core/folders"
import { inTrash, systemFolderOf } from "../../../core/folders-tree"

// 書庫のエントリの種類と、どこに在るか（システムフォルダか・ゴミ箱やバックヤードの中か）
export interface EntryStanding {
  kind: EntryKind
  systemFolder: boolean
  inTrash: boolean
  inBackyard: boolean
}
// エントリが、書庫のどのフォルダの中にも無い（無い物・書庫ホーム・ゴミ箱そのもの・読めない物）
export const NOT_IN_LIBRARY = "not-in-library"

// 書庫の木 folders での、エントリ entry の種類とどこに在るか
export function entryStandingOf(folders: Folders, entry: string): EntryStanding | typeof NOT_IN_LIBRARY {
  const place = placeOf(folders, entry)
  if (place === undefined) return NOT_IN_LIBRARY
  return {
    kind: place.ref.kind,
    systemFolder: systemFolderOf(folders[entry]) !== undefined,
    inTrash: inTrash(folders, entry),
    inBackyard: inBackyard(folders, entry),
  }
}
