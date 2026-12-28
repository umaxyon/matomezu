// 消えた先の片付け（対象の定義の boundRecords）: 消えたレコードを指す値を、消した書き込みと同じ書き込みで、指していた種類の定義が答える形に直す。
// 直して消したレコードを指す物も、続けて直す
import type { CoreCatalog } from "../core-catalog"
import type { BoundRecord } from "../def/subject"
import { fitsRecord, isUnheldRecord } from "../held-records"
import { keyValuesOf, matches } from "../record-keys"
import { find, type RecordSource } from "../record-source"
import { REMOVED, type RecordChange, recordKeyOf } from "../records"
import { boundRemovals } from "./bound-entry"

// 変わり records（その書き込みの物。読み口 source は書く前）で消えたレコードを指す値を直す変わりの並び（種類と id で重ならない。records が同じ書き込みで直したレコードは、その後の値から直す）。
// 直した形が種類の形に合わなければ、その種類の id を wrongShape に返す（E338）
export function boundRecordChanges(
  catalog: CoreCatalog,
  source: RecordSource,
  records: readonly RecordChange[],
): { changes: readonly RecordChange[] } | { wrongShape: string } {
  const bindings = [...catalog.subjects.values()].flatMap(s =>
    (s.boundRecords ?? []).map(b => ({ owner: s.id, binding: b as BoundRecord<unknown> })),
  )
  if (bindings.length === 0) return { changes: [] }
  const written = new Map(records.map(c => [recordKeyOf(c), c]))
  const out = new Map<string, RecordChange>()
  const now = (subject: string, id: string): unknown => {
    const c = out.get(recordKeyOf({ subject, id })) ?? written.get(recordKeyOf({ subject, id }))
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
      // 同じ書き込みで作った・直したレコードも見る。索引キーの条件は、そのあとの値で見る（without は、条件に合う物だけを受ける）
      const extra = "id" in read ? [] : records.flatMap(c => (c.subject === owner ? [c.id] : []))
      for (const id of new Set([...ids, ...extra])) {
        const was = now(owner, id)
        if (was === undefined || was === REMOVED) continue
        // 中身を持っていない行は、形だけを確かめて、そのまま渡す（直すときに後読みフィールドを読めば、行わずに常駐へ送る）
        const record = isUnheldRecord(was) ? (fitsRecord(def, was) ? was : undefined) : def.record.safeParse(was).data
        if (record === undefined) continue
        if ("where" in read && !matches(keyValuesOf(def, record), read.where)) continue
        const next = binding.without(record as never, gone.id)
        if (next === REMOVED) {
          const change = { subject: owner, id, record: REMOVED } as const
          out.set(recordKeyOf(change), change)
          queue.push(change)
          continue
        }
        if (next === record || JSON.stringify(next) === JSON.stringify(record)) continue
        if (!def.record.safeParse(next).success) return { wrongShape: owner }
        out.set(recordKeyOf({ subject: owner, id }), { subject: owner, id, record: next })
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
): { changes: readonly RecordChange[] } | { wrongShape: string } {
  const removed = boundRemovals(catalog, source, entries)
  if (removed.length === 0) return { changes: [] }
  const out = boundRecordChanges(catalog, source, removed)
  return "wrongShape" in out ? out : { changes: [...removed, ...out.changes] }
}

// 書くレコード c から、同じ書き込みの物 written にも読み口 source にも無いレコードを指すのを、それが消えたときと同じに外した物（消えた先の片付けの without。
// プロジェクトのインポートが、ファイルにもここにも無い物を指すのを外すのに使う。指す先は、レコードの中の字のうち、消えた先の片付けの読み方に c が合う物。
// 外して何も変わらなければ c.record のまま。外すと消える物は REMOVED。直した形が種類の形に合わなければ、その種類の id を wrongShape に返す（E338）
export function withoutMissing(
  catalog: CoreCatalog,
  source: RecordSource,
  written: { has(key: string): boolean }, // 同じ書き込みの物に、種類と id（recordKeyOf）の物が在るか
  c: RecordChange,
): { record: unknown } | { wrongShape: string } {
  const def = catalog.subjects.get(c.subject)
  if (!def?.boundRecords || c.record === REMOVED) return { record: c.record }
  const first = def.record.safeParse(c.record)
  if (!first.success) return { record: c.record }
  const texts = stringsIn(c.record)
  let record: unknown = first.data
  let keys = keyValuesOf(def, record)
  let changed = false
  for (const binding of def.boundRecords as readonly BoundRecord<unknown>[]) {
    for (const text of texts) {
      const read = binding.reads(text)
      if ("id" in read ? read.id !== c.id : !matches(keys, read.where)) continue
      if (written.has(recordKeyOf({ subject: binding.subject, id: text }))) continue
      if (source.byId(binding.subject, text) !== undefined) continue
      const next = binding.without(record, text)
      if (next === REMOVED) return { record: REMOVED }
      if (shallowSame(next, record)) continue
      const parsed = def.record.safeParse(next)
      if (!parsed.success) return { wrongShape: c.subject }
      record = parsed.data
      keys = keyValuesOf(def, record)
      changed = true
    }
  }
  return { record: changed && JSON.stringify(record) !== JSON.stringify(c.record) ? record : c.record }
}

// 2 つの値の、1 段目のフィールドが同じか（並びは中の物が同じ物か）。外して作り直しただけの物を、変わっていないと見る
function shallowSame(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
  const keys = Object.keys(x)
  if (keys.length !== Object.keys(y).length) return false
  return keys.every(k => {
    const [u, v] = [x[k], y[k]]
    if (u === v) return true
    return Array.isArray(u) && Array.isArray(v) && u.length === v.length && u.every((e, n) => e === v[n])
  })
}

// 値の中の字の全部（重ねない）
function stringsIn(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === "string") into.add(value)
  else if (Array.isArray(value)) for (const v of value) stringsIn(v, into)
  else if (typeof value === "object" && value !== null) for (const v of Object.values(value)) stringsIn(v, into)
  return into
}
