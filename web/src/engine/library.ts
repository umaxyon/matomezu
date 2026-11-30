// ブックと書庫の確かめと整え: 残したブック・フォルダの行の確かめ・システムフォルダ・読めない物のフォルダへの出し入れと完全に消す行。
// 台帳アセンブルの結果（Assembled）は、呼ぶたびに引数で受ける

import { checkBooks, checkOutsidePages } from "../core/book"
import { boundRemovals } from "../core/bound-entry"
import type { CoreCatalog } from "../core/core-catalog"
import { namingOf } from "../core/entries"
import { BROKEN, UNREADABLE_ID, unreadableFolderOf } from "../core/folders"
import { rowsHoldTree } from "../core/folders-tree"
import { outsideUnreadable, rawBooksOf, rowsById } from "../core/folders-unreadable"
import { translate } from "../core/i18n/i18n"
import type { RecordChange } from "../core/records"
import { restoreSettings, type Settings } from "../core/settings"
import { purgedRows, type RowWrites, settleLibrary, unreadableWarning } from "../core/unreadable"
import { unreadableOwners } from "../core/unreadable-owners"
import { SETTINGS_ROW_LINE, type Warning, warning, warningText } from "../core/warnings"
import { type Assembled, warningsOf } from "../store/plugin"
import { KEPT, withKeptRows } from "./kept-rows"
import { hostSource } from "./records"
import { type RowChange, rowChanges } from "./wire"

declare const crypto: { randomUUID(): string }

// engine.ts の matomezuCheckBooks の中身。rows は置き場所から読んだままのページとフォルダの行と、同じ順の行の鍵（アクションを行うときと同じ覚えで使い回す）
export function checkBookLines(of: Assembled, rows: string): string {
  const given = JSON.parse(rows) as { pages: unknown[]; folders: unknown[]; pageKeys?: string[]; folderKeys?: string[] }
  const books = rawBooksOf(
    withKeptRows(KEPT.pages, given.pages, given.pageKeys),
    withKeptRows(KEPT.folders, given.folders, given.folderKeys),
  )
  const read = checkBooks(of.catalog.core, books)
  const line = (n: Warning, unreadable: boolean) => ({
    book: n.params.book ?? "",
    code: n.code,
    warning: warningText(n),
    unreadable,
    params: n.params,
  })
  return JSON.stringify([...read.warnings.map(n => line(n, true)), ...read.partial.map(n => line(n, false))])
}

// engine.ts の matomezuCheckOutsidePages の中身。答えは、warning の有るページの id → その 1 行
export function checkOutsidePageLines(of: Assembled, pages: string): string {
  const found = checkOutsidePages(of.catalog.core, JSON.parse(pages) as unknown[])
  return JSON.stringify(Object.fromEntries(found.map(n => [n.params.id ?? "", warningText(n)])))
}

// engine.ts の matomezuCheckLibrary の中身
export function checkLibraryLine(folders: string, pages: string): string {
  return rowsHoldTree(JSON.parse(folders) as unknown[], JSON.parse(pages) as string[])
    ? ""
    : warningText(warning("W030", "", {}))
}

// engine.ts の matomezuSystemFolderTitles の中身
export function systemFolderTitlesOf(of: Assembled): string {
  const { messages, systemFolders } = of.catalog.core
  return JSON.stringify(
    Object.fromEntries([...systemFolders.values()].map(d => [d.id, translate(messages, "en", d.title)])),
  )
}

// ホストが置いたレコードを引く口で、種類 subject の id のレコードが在るか（口が無いか、今渡されていなければ分からない）
function recordThere(subject: string, id: string): boolean | undefined {
  const reads = (globalThis as { matomezuHostReads?: () => boolean }).matomezuHostReads
  const source = hostSource({})
  return source && reads?.() ? source.byId(subject, id) !== undefined : undefined
}

// engine.ts の matomezuSettleLibrary の中身
export function settleLibraryOf(of: Assembled, pages: string, folders: string, settings: string, now: string): string {
  const catalog = of.catalog.core
  const done = settleLibrary(catalog, JSON.parse(pages) as unknown[], JSON.parse(folders) as unknown[], {
    naming: namingOf(catalog, restoreSettings(JSON.parse(settings))),
    now,
    newId: () => crypto.randomUUID(),
    hasRecord: recordThere,
  })
  if (done === BROKEN) return JSON.stringify({ broken: true })
  return JSON.stringify({
    ...rowWrites(done.writes),
    ...boundRecordsOf(catalog, done.writes),
    moved: done.moved.map(u => ({ id: u.element.id, code: u.code, ...(u.type === undefined ? {} : { type: u.type }) })),
    returned: done.returned,
    purged: done.purged,
    added: done.added,
    numbered: done.numbered.map(n => ({ id: n.id, title: n.title })),
    warning: warningLineOf(done.writes.folders[UNREADABLE_ID], JSON.parse(folders) as unknown[]),
  })
}

// engine.ts の matomezuMovedIfOff の中身: 機能台帳 catalog（無効にした追加プラグインを外して台帳アセンブルした結果）で整えたら、読めない物のフォルダへ移る物（移す順。書かない）
export function movedIfOffOf(
  catalog: CoreCatalog,
  pages: string,
  folders: string,
  settings: Settings,
  now: string,
): string {
  const done = settleLibrary(catalog, JSON.parse(pages) as unknown[], JSON.parse(folders) as unknown[], {
    naming: namingOf(catalog, settings),
    now,
    newId: () => crypto.randomUUID(),
  })
  if (done === BROKEN) return JSON.stringify({ broken: true })
  return JSON.stringify({
    moved: done.moved.map(u => ({
      id: u.element.id,
      kind: u.element.kind,
      holder: u.holder,
      code: u.code,
      ...(u.type === undefined ? {} : { type: u.type }),
    })),
  })
}

// 書庫を整えるのに失敗した訳 reason（常駐が渡す。engine: 整える関数が失敗した・broken: 読めない物のフォルダの行が形に合わない・write: 書き込みが失敗した）ごとの、warning W033 に書く言い方
const SETTLE_FAILURES: Readonly<Record<"engine" | "broken" | "write", string>> = {
  engine: "engine failed",
  broken: "the unreadable folder does not fit its shape",
  write: "could not write",
}

// engine.ts の matomezuSettleFailed の中身
export function settleFailedLine(reason: string): string {
  return warningText(
    warning("W033", "", {
      reason: Object.hasOwn(SETTLE_FAILURES, reason) ? SETTLE_FAILURES[reason as keyof typeof SETTLE_FAILURES] : reason,
    }),
  )
}

// engine.ts の matomezuPurgedRows の中身
export function purgedRowsOf(of: Assembled, pages: string, folders: string, id: string): string {
  const rows = JSON.parse(folders) as unknown[]
  const done = purgedRows(JSON.parse(pages) as unknown[], rows, id)
  if (!done) return JSON.stringify({ none: true })
  return JSON.stringify({
    ...rowWrites(done),
    ...boundRecordsOf(of.catalog.core, done),
    warning: warningLineOf(done.folders[UNREADABLE_ID], rows),
  })
}

// 書く行の変わり writes で完全に消えるページ・フォルダに結び付くレコード（core/bound-entry.ts）を消す変わり（常駐が同じ書き込みで書く。無ければ空の組）
function boundRecordsOf(catalog: CoreCatalog, writes: RowWrites): { records?: readonly RecordChange[] } {
  const source = hostSource({})
  const records = source ? boundRemovals(catalog, source, [...writes.removedPages, ...writes.removedFolders]) : []
  return records.length === 0 ? {} : { records }
}

// 書く行の変わり writes を、engine の Output の pages・folders の形にした物（id の順）
function rowWrites(writes: RowWrites): { pages: RowChange[]; folders: RowChange[] } {
  const of = (puts: Readonly<Record<string, unknown>>, gone: readonly string[]) =>
    [...rowChanges(puts), ...gone.map(id => ({ id, removed: true as const }))].sort((a, b) => a.id.localeCompare(b.id))
  return { pages: of(writes.pages, writes.removedPages), folders: of(writes.folders, writes.removedFolders) }
}

// 書いた後の読めない物のフォルダの行 written（書かなければ、置き場所の行 folders の物）の warning W032 の 1 行（読めない物が無ければ空）
function warningLineOf(written: unknown, folders: readonly unknown[]): string {
  const folder = unreadableFolderOf(written === undefined ? folders : [written])
  const found = folder === BROKEN ? undefined : unreadableWarning(folder)
  return found ? warningText(found) : ""
}

// engine.ts の matomezuPluginProblems の中身: プラグインごとの問題（設定の追加プラグインの行に出す物）。
// unreadable は、読めない物のフォルダの直下の物のうち、そのプラグインの定義のせいで読めない物の数（pages は全部がページか）。持ち主の分からない物は数えない。
// warned は、定義の warning（台帳アセンブルが見つけた物のうち、SETTINGS_ROW_LINE が definition の番号）のあるプラグインの id
export function pluginProblemsOf(of: Assembled, pages: string, folders: string): string {
  const catalog = of.catalog.core
  const pageRows = JSON.parse(pages) as unknown[]
  const folderRows = JSON.parse(folders) as unknown[]
  const pageOf = rowsById(pageRows)
  const counts = new Map<string, { count: number; pages: boolean }>()
  for (const item of outsideUnreadable(pageRows, folderRows).unreadable) {
    if (item.ref === BROKEN) continue
    const kind = item.ref.entry.kind
    for (const plugin of unreadableOwners(catalog, { kind, code: item.ref.code, row: item.row }, id =>
      pageOf.get(id),
    )) {
      const was = counts.get(plugin) ?? { count: 0, pages: true }
      counts.set(plugin, { count: was.count + 1, pages: was.pages && kind === "page" })
    }
  }
  return JSON.stringify({
    unreadable: [...counts].map(([plugin, c]) => ({ plugin, ...c })),
    warned: [
      ...new Set(
        warningsOf(of.catalog).flatMap(n =>
          n.plugin === "" || SETTINGS_ROW_LINE[n.code] !== "definition" ? [] : [n.plugin],
        ),
      ),
    ],
  })
}
