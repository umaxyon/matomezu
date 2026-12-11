// 消えたレコードのバックヤードのブック: ブックの workKey が指すレコードが完全に消えると、持ち主のフォローステップを待たず、消した書き込みと同じ書き込みで
// core がそのブックを完全に消す（どのアクションでも、消えた先の片付けで消えたときも）。フォローステップは応じない（扱いは boundEntry の消去と同じ）
import type { CoreCatalog } from "../core-catalog"
import type { BackyardFollow } from "../def/follow-step"
import { backyardIdOf, type Library } from "../folders"
import type { RecordSource } from "../record-source"
import { REMOVED, type RecordChange } from "../records"
import { boundRecordChanges } from "./bound-records"

const keyOf = (c: { subject: string; id: string }) => `${c.subject}\n${c.id}`

// 書庫 library のバックヤードのブックのうち、変わり records（読み口 source は書く前）と、それに続く消えた先の片付けで消えるレコードを workKey に持つ物を、
// 完全に消す事の並び（バックヤードの印の順）
export function backyardRemovals(
  catalog: CoreCatalog,
  source: RecordSource,
  library: Pick<Library, "folders">,
  records: readonly RecordChange[],
): readonly BackyardFollow[] {
  const removed = records.filter(c => c.record === REMOVED)
  if (removed.length === 0) return []
  const bound = boundRecordChanges(catalog, source, records)
  const gone = new Set(
    [...removed, ...("changes" in bound ? bound.changes.filter(c => c.record === REMOVED) : [])].map(keyOf),
  )
  return [...catalog.backyards.keys()].sort().flatMap(backyard => {
    const row = library.folders[backyardIdOf(backyard)]
    if (row?.folderRole !== "backyard") return []
    return row.lineup.flatMap(r =>
      gone.has(keyOf(r.workKey)) ? [{ backyard, key: r.workKey, does: "purge" as const }] : [],
    )
  })
}
