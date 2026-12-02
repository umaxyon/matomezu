// 書庫のブックの並びに置いた参照エントリを、フォルダの表から引く

import type { BookFolder, Folders } from "../../../core/folders"
import type { ReferenceEntry } from "../../../core/schema/book"

// 参照エントリ id（どのブックにも無ければ undefined）
export function referenceEntryOf(folders: Folders, id: string): ReferenceEntry | undefined {
  const holder = bookOfReference(folders, id)
  return holder?.lineup.find((r): r is ReferenceEntry => r.kind === "reference" && r.id === id)
}

// 参照エントリ id を並びに置いているブックのフォルダ（どのブックにも無ければ undefined）
export function bookOfReference(folders: Folders, id: string): BookFolder | undefined {
  for (const f of Object.values(folders)) {
    if (f.folderRole === "book" && f.lineup.some(r => r.kind === "reference" && r.id === id)) return f
  }
  return undefined
}
