// 消えた先の片付け（対象の定義の boundRecords）: 消えたレコードを指す値を、消した書き込みと同じ書き込みで、指していた種類の定義が答える形に直す。
// 直して消したレコードを指す物も、続けて直す
import type { CoreCatalog } from "../core-catalog"
import type { BoundRecord } from "../def/subject"
import { find, type RecordSource } from "../record-source"
import { REMOVED, type RecordChange } from "../records"
import { boundRemovals } from "./bound-entry"

const keyOf = (c: { subject: string; id: string }) => `${c.subject}\n${c.id}`

// 変わり records（その書き込みの物。読み口 source は書く前）で消えたレコードを指す値を直す変わりの並び（種類と id で重ならない。records が同じ書き込みで直したレコードは、その後の値から直す）。
// 直した形が種類の形に合わなければ、断りの文を refused に返す
export function boundRecordChanges(
  catalog: CoreCatalog,
  source: RecordSource,
  records: readonly RecordChange[],
): { changes: readonly RecordChange[] } | { refused: string } {
  const bindings = [...catalog.subjects.values()].flatMap(s =>
    (s.boundRecords ?? []).map(b => ({ owner: s.id, binding: b as BoundRecord<unknown> })),
  )
  if (bindings.length === 0) return { changes: [] }
  const written = new Map(records.map(c => [keyOf(c), c]))
  const out = new Map<string, RecordChange>()
  const now = (subject: string, id: string): unknown => {
    const c = out.get(keyOf({ subject, id })) ?? written.get(keyOf({ subject, id }))
    return c !== undefined ? c.record : source.byId(subject, id)
  }
  const queue = records.filter(c => c.record === REMOVED)
  for (let gone = queue.shift(); gone !== undefined; gone = queue.shift()) {
    for (const { owner, binding } of bindings) {
      if (binding.subject !== gone.subject) continue
      const def = catalog.subjects.get(owner)
      if (!def) continue
      const read = binding.reads(gone.id)
      const ids = "id" in read ? [read.id] : Object.keys(find(catalog, source, owner, read.where))
      // 同じ書き込みで作った・直したレコードも見る（索引キーの条件に合うかは、直したあとの値では見ない）
      const extra = "id" in read ? [] : records.flatMap(c => (c.subject === owner ? [c.id] : []))
      for (const id of new Set([...ids, ...extra])) {
        const was = now(owner, id)
        if (was === undefined || was === REMOVED) continue
        const parsed = def.record.safeParse(was)
        if (!parsed.success) continue
        const next = binding.without(parsed.data, gone.id)
        if (next === REMOVED) {
          const change = { subject: owner, id, record: REMOVED } as const
          out.set(keyOf(change), change)
          queue.push(change)
          continue
        }
        if (JSON.stringify(next) === JSON.stringify(parsed.data)) continue
        if (!def.record.safeParse(next).success)
          return { refused: `${owner}: boundRecords returned a record of the wrong shape` }
        out.set(keyOf({ subject: owner, id }), { subject: owner, id, record: next })
      }
    }
  }
  return { changes: [...out.values()] }
}

// 完全に消えるページ・フォルダ entries（id）に結び付くレコードを消す変わりと、それを指す値を直す変わり（boundRemovals のあとに boundRecordChanges。
// 書き込みがほかにレコードを変えない、常駐が読めない物を完全に消す書き込みの物）
export function entryGoneChanges(
  catalog: CoreCatalog,
  source: RecordSource,
  entries: readonly string[],
): { changes: readonly RecordChange[] } | { refused: string } {
  const removed = boundRemovals(catalog, source, entries)
  if (removed.length === 0) return { changes: [] }
  const out = boundRecordChanges(catalog, source, removed)
  return "refused" in out ? out : { changes: [...removed, ...out.changes] }
}
