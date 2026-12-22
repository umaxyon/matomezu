// システムフォルダの下に映す行: 物を置かせないシステムフォルダの持ち主が、定義の拡張ポイント shownRows（base が書き足す）で、
// 書庫の画面のツリーと書庫の検索でそのフォルダの下に並べる行（レコードからも機能台帳からも組める）と、行を開く・消すコマンドを名乗る。
// 行は子の行を 1 段だけ持て、子のある行はツリーで開ける。開くコマンドを名乗らなければ、行を開くと選ぶだけで、中身の代わりに出すビューが選んだ行を読む。
// 並べた行は書庫のエントリでない行で、書庫が対象のアクションの対象にならず、書庫の画面もその操作（動かす・名前を変える・右クリックのメニュー）を出さない。
// ただし書庫のエントリを指す行（entry）は、その物の行として描き、開くとその物を開き、右クリックでその物のメニューを出す。
// AI の read_folder には出さない（レコードは read_records で読む）

import type { CommandId, SubjectId } from "../../../core/catalog"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import type { Naming } from "../../../core/entry-titles"
import { problem } from "../../../core/errors"
import type { Library } from "../../../core/folders"
import { type Kept, sameParts } from "../../../core/folders-books"
import { type RecordReader, readerOf, sourceOf } from "../../../core/record-source"
import type { Records } from "../../../core/records"
import type { PluginsCheckDef } from "../../../store/plugin"

declare module "../../../core/catalog" {
  interface SystemFolderExtras {
    shownRows?: ShownRowsDef
  }
}

// 名前を引く元: 書庫の表と名前を引く決まり
interface Titled {
  library: Library
  naming: Naming
}
// 名前を引かない（ShownRowsFrom の titled）
export const NOT_TITLED = "not-titled"

// 映す行を組む元: 機能台帳と、名乗った種類のレコードの読み口 read と、名前を引く元 titled（引かなければ NOT_TITLED）
interface ShownRowsFrom {
  catalog: CoreCatalog
  read: RecordReader
  titled: Titled | typeof NOT_TITLED
}

// 映す行の名乗り: reads は読むレコードの種類（読まなければ書かない）、rowsOf は並べる行（並べる順。titled が NOT_TITLED なら名前は NO_ROW_TITLE でよい）、
// open は行を開くスクリーンから呼ぶコマンド、remove は行を消すスクリーンから呼ぶコマンド（どちらも無ければ、その操作は無い）。どちらのコマンドも引数 { record: 行の id } を受ける
export interface ShownRowsDef {
  reads?: SubjectId
  rowsOf(from: ShownRowsFrom): readonly ShownRow[]
  open?: CommandId
  remove?: CommandId
}

// 映す行 1 つ: 名前で描く行か、書庫のエントリを指す行
export type ShownRow = TitledShownRow | EntryShownRow
// 名前で描く行: id と名前と、子の行 rows（子は子を持たない）。type はページのタイプの id（行をそのタイプのページの絵で描く。無ければ、タイプに依らないページの絵）
export interface TitledShownRow {
  id: string
  title: string
  type?: string
  rows?: readonly ShownChildRow[]
  entry?: never
}
// 書庫の実のエントリ（フォルダ・ブック・バインダ・ページ）entry を指す行: 名前と絵と開き方は base がその物から出す（title は読まず、名乗った open も使わない）。子の行は持たない
interface EntryShownRow {
  id: string
  title: string
  entry: string
  type?: never
  rows?: never
}
export type ShownChildRow = Omit<TitledShownRow, "rows" | "entry">
export const NO_ROW_TITLE = ""

// システムフォルダの印から、その下に並べる shownRows の行へ（映す物が無ければ空）
export type ShownRows = ReadonlyMap<string, readonly ShownRow[]>
export const NO_SHOWN_ROWS: ShownRows = new Map()

// 機能台帳 catalog の、映す行を名乗ったシステムフォルダの定義（印 → 名乗り）
export function shownRowsDefsOf(catalog: Pick<CoreCatalog, "systemFolders">): ReadonlyMap<string, ShownRowsDef> {
  const kept = defsKept.get(catalog.systemFolders)
  if (kept) return kept
  const made = new Map<string, ShownRowsDef>()
  for (const f of catalog.systemFolders.values()) if (f.shownRows !== undefined) made.set(f.id, f.shownRows)
  defsKept.set(catalog.systemFolders, made)
  return made
}
const defsKept = new WeakMap<CoreCatalog["systemFolders"], ReadonlyMap<string, ShownRowsDef>>()

// 映す行を組むのに読むレコードの種類（書庫の画面とそのコマンドの readsSubjects に足す）
export const shownRowsReadsOf = (catalog: Pick<CoreCatalog, "systemFolders">): readonly string[] => [
  ...new Set([...shownRowsDefsOf(catalog).values()].flatMap(d => (d.reads === undefined ? [] : [d.reads]))),
]

// 読み口 read から、映す行（titled を渡せば名前も引く）。配布元の登録が無くて書庫に出さない物 catalogHidden を指す行は、出さない（レコードは残るので、登録が戻ればまた出る）
export function shownRowsOf(
  catalog: CoreCatalog,
  read: RecordReader,
  catalogHidden: readonly string[],
  titled: Titled | typeof NOT_TITLED = NOT_TITLED,
): ShownRows {
  const defs = shownRowsDefsOf(catalog)
  if (defs.size === 0) return NO_SHOWN_ROWS
  const hidden = new Set(catalogHidden)
  const made = new Map<string, readonly ShownRow[]>()
  for (const [mark, def] of defs) {
    const rows = def.rowsOf({ catalog, read, titled })
    made.set(mark, hidden.size === 0 ? rows : rows.filter(r => r.entry === undefined || !hidden.has(r.entry)))
  }
  return made
}

// 出した映す行の覚え: レコードごとに、出した元の機能台帳と書庫の表と書庫に出さない物と言語（元が同じなら出し直さない）
const rowsKept = new WeakMap<Records, Kept<ShownRows>>()

// 持っているレコード s.records から、名前も引いた映す行（書庫の画面と書庫の検索が描く物）
export function shownRowsIn(
  catalog: CoreCatalog,
  s: Library & { records: Records; catalogHidden: readonly string[] },
  naming: Naming,
): ShownRows {
  const parts = [catalog, s.folders, s.pages, s.catalogHidden, naming.lang]
  const kept = rowsKept.get(s.records)
  if (kept && sameParts(kept.parts, parts)) return kept.made
  const made = shownRowsOf(
    catalog,
    readerOf(catalog, sourceOf(s.records), shownRowsReadsOf(catalog)),
    s.catalogHidden,
    {
      library: s,
      naming,
    },
  )
  rowsKept.set(s.records, { parts, made })
  return made
}

// 映す行 id が指す書庫の実のエントリの id（指さない行・映す行でなければ undefined）
export function entryOfRow(rows: ShownRows, id: string): string | undefined {
  for (const under of rows.values()) {
    const row = under.find(r => r.id === id)
    if (row !== undefined) return row.entry
  }
  return undefined
}

// 映す行 id を並べているシステムフォルダの印（子の行も探す。並べていなければ undefined）
export function rowFolderOf(rows: ShownRows, id: string): string | undefined {
  for (const [mark, under] of rows) if (under.some(r => r.id === id || r.rows?.some(c => c.id === id))) return mark
  return undefined
}

// 子の行 id を持つ映す行の id（子の行でなければ undefined）
export function parentRowOf(rows: ShownRows, id: string): string | undefined {
  for (const under of rows.values()) {
    const parent = under.find(r => r.rows?.some(c => c.id === id))
    if (parent) return parent.id
  }
  return undefined
}

// 映す行 id の子の行（子を持つ行でなければ undefined）
export function childRowsOf(rows: ShownRows, id: string): readonly ShownChildRow[] | undefined {
  for (const under of rows.values()) {
    const row = under.find(r => r.id === id)
    if (row?.rows !== undefined) return row.rows
  }
  return undefined
}

// shownRows を名乗れるのは、物を置かせない（holdsNothing）システムフォルダだけで、読む種類が機能台帳に在るもの
export const SHOWN_ROWS_CHECK: CatalogCheckDef = catalog =>
  [...catalog.systemFolders.values()].flatMap(f => {
    const def = f.shownRows
    if (def === undefined) return []
    if (f.holdsNothing !== true) return [problem("E099", { id: f.id })]
    return def.reads === undefined || catalog.subjects.has(def.reads)
      ? []
      : [problem("E144", { id: f.id, subject: def.reads })]
  })

// shownRows が名指す開く・消すコマンド（名指したときだけ）は、名乗ったプラグインの、スクリーンから呼ぶコマンド（onScreen を持つステージのコマンドも数える。でなければ E145）。書庫の行を開くのはビジターの窓にもあるので、開くコマンドはビジターに見せる物（でなければ E146）
export const SHOWN_ROWS_COMMANDS_CHECK: PluginsCheckDef = (_catalog, plugins) =>
  plugins.flatMap(p => {
    const own = new Map((p.commands ?? []).map(c => [c.id, c]))
    return (p.systemFolders ?? []).flatMap(f => {
      const def = f.shownRows
      if (def === undefined) return []
      const named = [def.open, def.remove].filter(id => id !== undefined)
      // スクリーンから呼ぶコマンドと、スクリーンで呼ばれたときの定義（onScreen）を持つコマンド
      const onScreen = (id: string) => {
        const c = own.get(id)
        return c !== undefined && (c.from === "screen" || c.onScreen !== undefined)
      }
      const wrong = named.filter(id => !onScreen(id))
      if (wrong.length > 0) return wrong.map(command => problem("E145", { id: f.id, command }))
      if (def.open === undefined || own.get(def.open)?.shownToVisitors === true) return []
      return [problem("E146", { id: f.id, command: def.open })]
    })
  })
