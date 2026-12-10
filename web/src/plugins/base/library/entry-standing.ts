// 書庫のエントリの在り方: ほかのプラグインが、エントリの種類と、どこに在るか（システムフォルダか・ゴミ箱やバックヤードの中か）を見る口
import { type EntryKind, inBackyard, placeOf } from "../../../core/entries"
import type { Folders } from "../../../core/folders"
import { inTrash, systemFolderOf } from "../../../core/folders-tree"

export interface EntryStanding {
  kind: EntryKind
  systemFolder: string | undefined // システムフォルダなら、その印
  inTrash: boolean
  inBackyard: boolean
}

// 書庫の木 folders での、エントリ entry の在り方（どのフォルダの中にも無い物・書庫ホーム・ゴミ箱そのものは undefined）
export function entryStandingOf(folders: Folders, entry: string): EntryStanding | undefined {
  const place = placeOf(folders, entry)
  if (place === undefined) return undefined
  return {
    kind: place.ref.kind,
    systemFolder: systemFolderOf(folders[entry]),
    inTrash: inTrash(folders, entry),
    inBackyard: inBackyard(folders, entry),
  }
}
