// システムフォルダの下に映すレコード: 物を置かせないシステムフォルダの持ち主が、定義の拡張ポイント shownRecords（base が書き足す）で、
// 書庫の画面のツリーと書庫の検索でそのフォルダの下に並べる行（読むレコードの種類・並べる行の id・行の名前）と、行を開く・消すコマンドを名乗る。
// 並べた行は書庫のエントリでない行で、書庫が対象のアクションの対象にならず、書庫の画面もその操作（動かす・名前を変える・右クリックのメニュー）を出さない。
// AI の read_folder には出さない（レコードは read_records で読む）

import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import type { Naming } from "../../../core/entry-titles"
import { problem } from "../../../core/errors"
import type { Library } from "../../../core/folders"
import { type Kept, sameParts } from "../../../core/folders-books"
import { type RecordReader, readerOf, sourceOf } from "../../../core/record-source"
import type { Records } from "../../../core/records"

declare module "../../../core/catalog" {
  interface SystemFolderExtras {
    shownRecords?: ShownRecordsDef
  }
}

// 映すレコードの名乗り: subject は読むレコードの種類、idsOf は並べる行のレコードの id（並べる順）、titleOf は行の名前（library と naming は書庫の表と名前を引く決まり）、
// open は行を開くスクリーンから呼ぶコマンド、remove は行を消すスクリーンから呼ぶコマンド（無ければ消せない）。どちらのコマンドも引数 { record: レコードの id } を受ける
export interface ShownRecordsDef {
  subject: string
  idsOf(read: RecordReader): readonly string[]
  titleOf(read: RecordReader, id: string, library: Library, naming: Naming): string
  open: string
  remove?: string
}

// 映すレコードの行 1 つ: レコードの id と名前（名前を引かずに組んだ物は NO_RECORD_TITLE）
export interface ShownRecordRow {
  id: string
  title: string
}
const NO_RECORD_TITLE = ""

// システムフォルダの印から、その下に映すレコードの行へ（映す物が無ければ空）
export type ShownRecords = ReadonlyMap<string, readonly ShownRecordRow[]>
export const NO_SHOWN_RECORDS: ShownRecords = new Map()

// 機能台帳 catalog の、映すレコードを名乗ったシステムフォルダの定義（印 → 名乗り）
export function shownRecordsDefsOf(catalog: Pick<CoreCatalog, "systemFolders">): ReadonlyMap<string, ShownRecordsDef> {
  const kept = defsKept.get(catalog.systemFolders)
  if (kept) return kept
  const made = new Map<string, ShownRecordsDef>()
  for (const f of catalog.systemFolders.values()) if (f.shownRecords !== undefined) made.set(f.id, f.shownRecords)
  defsKept.set(catalog.systemFolders, made)
  return made
}
const defsKept = new WeakMap<CoreCatalog["systemFolders"], ReadonlyMap<string, ShownRecordsDef>>()

// 映すレコードを読むのに要る種類（書庫の画面とそのコマンドの readsSubjects に足す）
export const shownRecordsReadsOf = (catalog: Pick<CoreCatalog, "systemFolders">): readonly string[] => [
  ...new Set([...shownRecordsDefsOf(catalog).values()].map(d => d.subject)),
]

// 読み口 read から、映すレコードの行（titled を渡せば名前も引く。渡さなければ NO_RECORD_TITLE）
export function shownRecordRowsOf(
  catalog: Pick<CoreCatalog, "systemFolders">,
  read: RecordReader,
  titled?: { library: Library; naming: Naming },
): ShownRecords {
  const defs = shownRecordsDefsOf(catalog)
  if (defs.size === 0) return NO_SHOWN_RECORDS
  const made = new Map<string, readonly ShownRecordRow[]>()
  for (const [mark, def] of defs)
    made.set(
      mark,
      def.idsOf(read).map(id => ({
        id,
        title: titled ? def.titleOf(read, id, titled.library, titled.naming) : NO_RECORD_TITLE,
      })),
    )
  return made
}

// 出した映すレコードの行の覚え: レコードごとに、出した元の機能台帳と書庫の表と言語（元が同じなら出し直さない）
const rowsKept = new WeakMap<Records, Kept<ShownRecords>>()

// 持っているレコード s.records から、名前も引いた映すレコードの行（書庫の画面と書庫の検索が描く物）
export function shownRecordsIn(catalog: CoreCatalog, s: Library & { records: Records }, naming: Naming): ShownRecords {
  const parts = [catalog, s.folders, s.pages, naming.lang]
  const kept = rowsKept.get(s.records)
  if (kept && sameParts(kept.parts, parts)) return kept.made
  const made = shownRecordRowsOf(catalog, readerOf(catalog, sourceOf(s.records), shownRecordsReadsOf(catalog)), {
    library: s,
    naming,
  })
  rowsKept.set(s.records, { parts, made })
  return made
}

// 映すレコードの行 id を並べているシステムフォルダの印（並べていなければ undefined）
export function recordFolderOf(records: ShownRecords, id: string): string | undefined {
  for (const [mark, rows] of records) if (rows.some(r => r.id === id)) return mark
  return undefined
}

// shownRecords を名乗れるのは、物を置かせない（holdsNothing）システムフォルダだけで、読む種類が機能台帳に在るもの
export const SHOWN_RECORDS_CHECK: CatalogCheckDef = catalog =>
  [...catalog.systemFolders.values()].flatMap(f => {
    const def = f.shownRecords
    if (def === undefined) return []
    if (f.holdsNothing !== true) return [problem("E099", { id: f.id })]
    return catalog.subjects.has(def.subject) ? [] : [problem("E144", { id: f.id, subject: def.subject })]
  })
