// プラグインの見た目が使う、レコードのフック（matomezu/ui）: 対象の定義の種類のレコードを、索引キーの条件と並びで読む

import { useEffect, useMemo } from "react"
import { useShallow } from "zustand/react/shallow"
import type { SubjectId } from "../core/catalog"
import type { RecordOf, RecordRowOf } from "../core/def/action"
import { backyardBookOf, backyardEntryOf, NO_BACKYARD_ENTRY } from "../core/entries"
import type { BackyardEntry, WorkKey } from "../core/folders"
import { isUnheldRecord } from "../core/held-records"
import { type Condition, type ConditionOf, inOrder, type Order, type OrderOf, unknownKey } from "../core/record-keys"
import { find, parsedRecord, type RecordReader, readerOf, sourceOf, windowRow } from "../core/record-source"
import { NO_RECORD } from "../core/records"
import { NO_BOOK } from "../store/commands/def"
import { useMatomezuState } from "./store-context"
import { useActions, useCoreCatalog } from "./view-hooks"

// useRecords の読み方: 索引キーの条件（全部を読むなら空）・並び（無ければ id の順）・件数（無ければ合う全部）。
// 合うか・並びは、アクションの reads とホストの読みと同じ関数（core/record-keys.ts）で決める
// 条件と並びに書けるのは、種類 T が宣言した索引キーの名前と、その値の型だけ
export interface RecordsQuery<T extends SubjectId> {
  where: readonly ConditionOf<T>[]
  order?: OrderOf<T>
  limit?: number
}

// 対象の定義の種類 subject のレコードのうち、query に合う物。後読みフィールドを除いた形が、定義の record に合わない物は返さない。
// 宣言に無い索引キーを条件か並びに書けば、何も返さない。返す配列は、その種類のレコードと query が変わらない間は同じ参照
export function useRecords<const T extends SubjectId>(subject: T, query: RecordsQuery<T>): readonly RecordRowOf<T>[] {
  const catalog = useCoreCatalog()
  const table = useMatomezuState(s => s.records[subject])
  const asked = JSON.stringify(query)
  return useMemo(() => {
    const { where, order, limit } = JSON.parse(asked) as { where: readonly Condition[]; order?: Order; limit?: number }
    const def = catalog.subjects.get(subject)
    // 並びのキーは find が見ないので、ここで確かめる（宣言に無ければ何も返さない）
    if (!def || unknownKey(def, [], order) !== null) return []
    const rows = Object.entries(find(catalog, sourceOf({ [subject]: table ?? {} }), subject, where))
      .filter(([, r]) => windowRow(def, r.record) !== NO_RECORD)
      .map(([id, r]) => ({ id, keys: r.keys, record: r.record }))
    return inOrder(rows, order)
      .slice(0, limit)
      .map(r => r.record) as RecordRowOf<T>[]
  }, [catalog, subject, table, asked])
}

// 種類 subject の id のレコード 1 件（無いか、後読みフィールドを除いた形が、定義の record に合わなければ NO_RECORD）
export function useRecord<const T extends SubjectId>(subject: T, id: string): RecordRowOf<T> | typeof NO_RECORD {
  const catalog = useCoreCatalog()
  const one = useMatomezuState(s => s.records[subject]?.[id])
  return useMemo(() => {
    const def = catalog.subjects.get(subject)
    return def ? (windowRow(def, one) as RecordRowOf<T> | typeof NO_RECORD) : NO_RECORD
  }, [catalog, subject, one])
}

// 後読みフィールドがまだ届いていないときの、useWholeRecord の答え
export const RECORD_WAITING = "waiting"
// 種類 subject の id のレコード 1 件を、後読みフィールド（対象の定義の heldLater）まで全部。描いている間だけ、その中身を窓に持つ。
// まだ届いていなければ RECORD_WAITING（その間に「無い」と見せない）、無いか、定義の record に合わなければ NO_RECORD
export function useWholeRecord<const T extends SubjectId>(
  subject: T,
  id: string,
): RecordOf<T> | typeof RECORD_WAITING | typeof NO_RECORD {
  const catalog = useCoreCatalog()
  const row = useRecord(subject, id)
  const { holdRecords } = useActions()
  // 形が合わないと分かっても持ち続ける（手放すと抜いた行に戻り、頼み直しを繰り返す）
  const there = useMatomezuState(s => s.records[subject]?.[id] !== undefined)
  useEffect(() => (there ? holdRecords([{ subject, id }]) : undefined), [there, subject, id, holdRecords])
  if (row === NO_RECORD) return NO_RECORD
  if (isUnheldRecord(row)) return RECORD_WAITING
  const def = catalog.subjects.get(subject)
  return def ? (parsedRecord(def, row) as RecordOf<T> | typeof NO_RECORD) : NO_RECORD
}

// ブックがバックヤードに直に無いときの、useBackyardEntry の答え
export { NO_BACKYARD_ENTRY }

// ブック book（ブックでなければ NO_BOOK）がバックヤードに直に在れば、そのバックヤードの印と workKey（無ければ NO_BACKYARD_ENTRY）
export function useBackyardEntry(book: { id: string } | typeof NO_BOOK): BackyardEntry | typeof NO_BACKYARD_ENTRY {
  return useMatomezuState(
    useShallow(s => (book === NO_BOOK ? undefined : backyardEntryOf(s.folders, book.id)) ?? NO_BACKYARD_ENTRY),
  )
}

// バックヤードの印 backyard の、workKey のブックの id（まだ無ければ NO_BACKYARD_BOOK）
export const NO_BACKYARD_BOOK = "none"
export function useBackyardBook(backyard: string, workKey: WorkKey): string | typeof NO_BACKYARD_BOOK {
  return useMatomezuState(s => backyardBookOf(s, backyard, workKey) ?? NO_BACKYARD_BOOK)
}

// 種類 subjects のレコードを読む読み口（窓に在るレコードから。ほかの種類は none と空）
export function useRecordReader(subjects: readonly string[]): RecordReader {
  const catalog = useCoreCatalog()
  const tables = useMatomezuState(
    useShallow(s => Object.fromEntries(subjects.flatMap(k => (s.records[k] ? [[k, s.records[k]]] : [])))),
  )
  const named = subjects.join("\n")
  return useMemo(() => readerOf(catalog, sourceOf(tables), named.split("\n")), [catalog, tables, named])
}
