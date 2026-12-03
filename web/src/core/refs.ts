// レコードが指すほかのレコード: 対象の定義の refers が答える参照を、アクションが読んだレコード（reads）と読み口から引く。
// 読み口が無く、読んだレコードにも指す種類が無ければ引けない（"unreadable"）。引けないまま認可ステップに渡すと見逃すので、core は渡さずに断る
import type { CoreCatalog } from "./core-catalog"
import type { ReferredRecord } from "./def/permission"
import type { RecordSource } from "./record-source"
import { NO_RECORD, REMOVED, type Records } from "./records"

// レコード（none・removed なら参照は無い）が指す参照を、reads から引いたもの（引けないレコードは none）。
// reads に無い種類の参照は、読み口 source から引く
export function referredRecordsOf(
  catalog: CoreCatalog,
  subject: string,
  record: unknown,
  reads: Records,
  source?: RecordSource,
): readonly ReferredRecord[] | "unreadable" {
  if (record === NO_RECORD || record === REMOVED) return []
  const def = catalog.subjects.get(subject)
  const refs = def?.refers?.(record as never) ?? []
  const out: ReferredRecord[] = []
  for (const r of refs) {
    const table = reads[r.subject]
    if (table === undefined && !source) return "unreadable"
    out.push({ ...r, record: table?.[r.id] ?? source?.byId(r.subject, r.id) ?? NO_RECORD })
  }
  return out
}

// レコードのアノテーションに行うアクションを問うときの、問うレコード: 種類 subject のレコード record（none・removed も）と、それが指す参照（引けなければ "unreadable"）。
// 行うとき（core/perform-permit.ts）と、ステージを並べないスクリーンで道具を使えるか（core/tools.ts の screenToolUsable）が、同じ形で問う
export function annotationHolderAsked(
  catalog: CoreCatalog,
  subject: string,
  record: unknown,
  reads: Records,
  source?: RecordSource,
): { record: unknown; refs: readonly ReferredRecord[]; subject: string } | "unreadable" {
  const refs = referredRecordsOf(catalog, subject, record, reads, source)
  return refs === "unreadable" ? refs : { record, refs, subject }
}
