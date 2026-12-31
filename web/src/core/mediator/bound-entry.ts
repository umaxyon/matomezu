// 書庫のエントリに結び付くレコード（対象の定義の boundEntry）: 完全に消えたエントリに結び付くレコードを、消す変わりにする。
// アクションの書き込み（core/perform-world-gone.ts）と、読めない物のフォルダから完全に消す書き込み（core の読む関数が決めて常駐が書く）で同じ決まりを使う
import type { CoreCatalog } from "../core-catalog"
import { find, type RecordSource } from "../record-source"
import { REMOVED, type RecordChange, recordKeyOf } from "../records"

// 完全に消えたページ・フォルダ（バインダ・ブックも）の id gone に結び付くレコードを、読み口 source から引いて消す変わりの並び（種類と id で重ならない）
export function boundRemovals(
  catalog: CoreCatalog,
  source: RecordSource,
  gone: readonly string[],
): readonly RecordChange[] {
  const removed = new Map<string, RecordChange>()
  if (gone.length === 0) return []
  for (const s of catalog.subjects.values()) {
    if (s.boundEntry === undefined) continue
    for (const entry of gone)
      for (const id of Object.keys(find(catalog, source, s.id, [{ key: s.boundEntry, eq: entry }], true)))
        removed.set(recordKeyOf({ subject: s.id, id }), { subject: s.id, id, record: REMOVED })
  }
  return [...removed.values()]
}

// 種類 subject のレコードが結び付くエントリの id を値に持つ索引キーの名前（種類が機能台帳に無い・結び付かないなら undefined）
export const boundEntryKeyOf = (catalog: CoreCatalog, subject: string): string | undefined =>
  catalog.subjects.get(subject)?.boundEntry

// 種類 subject のレコード record が結び付くエントリの id（種類が機能台帳に無い・結び付かないなら undefined）
export function boundEntryOf(catalog: CoreCatalog, subject: string, record: unknown): unknown {
  const def = catalog.subjects.get(subject)
  return def?.boundEntry === undefined ? undefined : def.keys?.[def.boundEntry]?.of(record as never)
}
