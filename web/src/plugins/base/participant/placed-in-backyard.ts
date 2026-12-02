// 持ち主のプラグインのブックを、バックヤードに置く

import { placeOf } from "../../../core/entries"
import { backyardIdOf, type Library, sameWorkKey, type WorkKey } from "../../../core/folders"
import { withFolders } from "../utils/placed-entry"

// まだどこにも入っていないブック book（withBook で行を足した物）を、バックヤード（印 backyard）の並びの末尾に workKey key で置いた書庫。
// ブックが無いかもう入っている（no-entry）、バックヤードの行が無い（no-folder）、同じ workKey のブックがもう在る（work-key-taken）なら、その訳
export function placedInBackyard(
  library: Library,
  book: string,
  backyard: string,
  key: WorkKey,
): Library | "no-entry" | "no-folder" | "work-key-taken" {
  const { folders } = library
  if (folders[book]?.folderRole !== "book" || placeOf(folders, book)) return "no-entry"
  const row = folders[backyardIdOf(backyard)]
  if (row?.folderRole !== "backyard") return "no-folder"
  if (row.lineup.some(r => sameWorkKey(r.workKey, key))) return "work-key-taken"
  return withFolders(library, {
    [row.id]: { ...row, lineup: [...row.lineup, { kind: "book", id: book, workKey: key }] },
  })
}
