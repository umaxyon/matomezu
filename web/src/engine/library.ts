// ブックと書庫の確かめと整え: 残したブック・フォルダの行の確かめ・システムフォルダ・読めない物のフォルダへの出し入れと完全に消す行。
// 台帳アセンブルの結果（Assembled）は、呼ぶたびに引数で受ける

import { catalogBooksOf, checkBooks, checkOutsidePages } from "../core/book-read"
import type { CoreCatalog } from "../core/core-catalog"
import { namingOf } from "../core/entry-titles"
import { fail } from "../core/errors"
import type { Folder } from "../core/folders"
import { BROKEN, backyardIdOf, UNREADABLE_ID, unreadableFolderOf } from "../core/folders"
import { rowsHoldTree } from "../core/folders-tree"
import { outsideUnreadable, rawBooksOf, rowsById } from "../core/folders-unreadable"
import { translate } from "../core/i18n/i18n"
import {
  purgedRows,
  type RowWrites,
  removedCatalogRows,
  settleLibrary,
  unreadableWarning,
} from "../core/library-settle"
import { entryGoneChanges } from "../core/mediator"
import type { RecordChange } from "../core/records"
import { restoreSettings, type Settings } from "../core/settings"
import { unreadableOwners } from "../core/unreadable-owners"
import { type Warning, type WarningLine, warning, warningLine } from "../core/warnings"
import { shownBackyardsOf } from "../plugins/base"
import { type Assembled, type Catalog, warningsOf } from "../store/plugin"
import { KEPT, rowsOfKeys } from "./kept-rows"
import { hostSource } from "./records"
import { type RowChange, rowChanges } from "./wire"

declare const crypto: { randomUUID(): string }

// engine.ts の matomezuCheckBooks の中身。rows は置き場所から読んだままのページとフォルダの行と、同じ順の行の鍵（アクションを行うときと同じ覚えで使い回す）
export function checkBookLines(of: Assembled, rows: string): string {
  const given = JSON.parse(rows) as { pages: unknown[]; folders: unknown[]; pageKeys?: string[]; folderKeys?: string[] }
  const books = rawBooksOf(
    rowsOfKeys(KEPT.pages, given.pages, given.pageKeys),
    rowsOfKeys(KEPT.folders, given.folders, given.folderKeys),
  )
  const read = checkBooks(of.catalog.core, books)
  const line = (n: Warning, unreadable: boolean) => ({
    book: n.params.book ?? "",
    code: n.code,
    warning: warningLine(n),
    unreadable,
    params: n.params,
  })
  return JSON.stringify([...read.warnings.map(n => line(n, true)), ...read.partial.map(n => line(n, false))])
}

// engine.ts の matomezuCheckOutsidePages の中身。答えは、warning の有るページの id → その 1 行
export function checkOutsidePageLines(of: Assembled, pages: string): string {
  const found = checkOutsidePages(of.catalog.core, JSON.parse(pages) as unknown[])
  return JSON.stringify(Object.fromEntries(found.map(n => [n.params.id ?? "", warningLine(n)])))
}

// engine.ts の matomezuCheckLibrary の中身。folderKeys はフォルダの行の鍵の並び（本文は、アクションを行うときと同じ覚えから引く）
export function checkLibraryLine(folderKeys: string, pages: string): string {
  return rowsHoldTree(rowsOfKeys(KEPT.folders, [], JSON.parse(folderKeys) as string[]), JSON.parse(pages) as string[])
    ? "null"
    : JSON.stringify(warningLine(warning("W030", "", {})))
}

// engine.ts の matomezuSystemFolders の中身: システムフォルダの定義の id ごとに、AI に見せる名前（英語）と、中に映すバックヤードの行の id（映さなければ書かない）
export function systemFoldersOf(of: Assembled): string {
  const catalog = of.catalog.core
  const shown = shownBackyardsOf(catalog)
  return JSON.stringify(
    Object.fromEntries(
      [...catalog.systemFolders.values()].map(d => {
        const backyard = shown.get(d.id)
        const title = translate(catalog.messages, "en", d.title)
        return [d.id, backyard === undefined ? { title } : { title, backyard: backyardIdOf(backyard) }]
      }),
    ),
  )
}

// ホストが置いたレコードを引く口で、種類 subject の id のレコードが在るか（口が無いか、今渡されていなければ分からない）
function recordThere(subject: string, id: string): boolean | undefined {
  const { matomezuHostReads: reads, matomezuHostHasRecord: has } = globalThis as {
    matomezuHostReads?: () => boolean
    matomezuHostHasRecord?: (subject: string, id: string) => boolean
  }
  return has && reads?.() ? has(subject, id) : undefined
}

// engine.ts の matomezuSettleLibrary の中身。pageKeys・folderKeys は行の鍵の並び（checkBookLines と同じ覚えで、読んだ行を使い回す）
export function settleLibraryOf(
  of: Assembled,
  pageKeys: string,
  folderKeys: string,
  settings: string,
  now: string,
): string {
  const catalog = of.catalog.core
  const pageRows = rowsOfKeys(KEPT.pages, [], JSON.parse(pageKeys) as string[])
  const folderRows = rowsOfKeys(KEPT.folders, [], JSON.parse(folderKeys) as string[])
  const done = settleLibrary(catalog, pageRows, folderRows, {
    naming: namingOf(catalog, restoreSettings(JSON.parse(settings))),
    now,
    newId: () => crypto.randomUUID(),
    hasRecord: recordThere,
  })
  if (done === BROKEN) return JSON.stringify({ broken: true })
  const { writes } = done
  return JSON.stringify({
    ...rowWrites(writes),
    ...boundRecordsOf(catalog, done.writes),
    moved: done.moved.map(u => ({ id: u.element.id, code: u.code, ...(u.type === undefined ? {} : { type: u.type }) })),
    returned: done.returned,
    purged: done.purged,
    added: done.added,
    numbered: done.numbered.map(n => ({ id: n.id, title: n.title })),
    migrated: done.migrated,
    warning: warningLineOf(writes.folders[UNREADABLE_ID], folderRows),
    owners: unreadableOwnersOf(
      catalog,
      applied(pageRows, writes.pages, writes.removedPages),
      applied(folderRows, writes.folders, writes.removedFolders),
    ),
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
  return JSON.stringify(
    warningLine(
      warning("W033", "", {
        reason: Object.hasOwn(SETTLE_FAILURES, reason)
          ? SETTLE_FAILURES[reason as keyof typeof SETTLE_FAILURES]
          : reason,
      }),
    ),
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

// 書く行の変わり writes で完全に消えるページ・フォルダに結び付くレコードを消す変わりと、それを指す値を直す変わり（core/mediator の entryGoneChanges。
// 常駐が同じ書き込みで書く。無ければ空の組）。直した形が種類の形に合わなければ投げる（その書き込みをしない）
function boundRecordsOf(
  catalog: CoreCatalog,
  writes: Pick<RowWrites, "removedPages" | "removedFolders">,
): { records?: readonly RecordChange[] } {
  const source = hostSource({})
  if (!source) return {}
  const out = entryGoneChanges(catalog, source, [...writes.removedPages, ...writes.removedFolders])
  if ("wrongShape" in out) fail("E338", { subject: out.wrongShape })
  return out.changes.length === 0 ? {} : { records: out.changes }
}

// 書く行の変わり writes を、engine の Output の pages・folders の形にした物（id の順）
function rowWrites(writes: RowWrites): { pages: RowChange[]; folders: RowChange[] } {
  const of = (puts: Readonly<Record<string, unknown>>, gone: readonly string[]) =>
    [...rowChanges(puts), ...gone.map(id => ({ id, removed: true as const }))].sort((a, b) => a.id.localeCompare(b.id))
  return { pages: of(writes.pages, writes.removedPages), folders: of(writes.folders, writes.removedFolders) }
}

// 書いた後の読めない物のフォルダの行 written（書かなければ、置き場所の行 folders の物）の warning W032（読めない物が無ければ null）
function warningLineOf(written: unknown, folders: readonly unknown[]): WarningLine | null {
  const folder = unreadableFolderOf(written === undefined ? folders : [written])
  const found = folder === BROKEN ? undefined : unreadableWarning(folder)
  return found ? warningLine(found) : null
}

// 読めない物のフォルダの直下の物ごとの、読めない原因の定義のプラグイン（core/unreadable-owners.ts。持ち主の分からない物は入れない）。
// 常駐が書庫を整えたあとの行 pageRows・folderRows で組み、設定画面の追加プラグインの行が、窓の手元の読めない物のフォルダの物を数えるのに使う
function unreadableOwnersOf(
  catalog: CoreCatalog,
  pageRows: readonly unknown[],
  folderRows: readonly unknown[],
): Record<string, string[]> {
  const pageOf = rowsById(pageRows)
  const folderOf = rowsById(folderRows)
  const out: Record<string, string[]> = {}
  for (const item of outsideUnreadable(pageRows, folderRows).unreadable) {
    if (item.ref === BROKEN) continue
    // ブックかバインダの中に在った物は、ステージエントリでない
    const role = folderOf.get(item.ref.from[0] ?? "")?.folderRole
    const unit = {
      kind: item.ref.entry.kind,
      code: item.ref.code,
      row: item.row,
      outermost: role !== "book" && role !== "binder",
    }
    const owners = unreadableOwners(catalog, unit, id => pageOf.get(id))
    // 並びを決めておく（トーストと一覧は、同じ持ち主の物を 1 つの訳にまとめる）
    if (owners.size > 0) out[item.id] = [...owners].sort()
  }
  return out
}

// 行 rows に、書く行の変わり（足す・替える行 puts と消す id gone）を当てた行
function applied(
  rows: readonly unknown[],
  puts: Readonly<Record<string, unknown>>,
  gone: readonly string[],
): unknown[] {
  const byId = new Map(rows.map(r => [(r as { id: string }).id, r]))
  for (const [id, r] of Object.entries(puts)) byId.set(id, r)
  for (const id of gone) byId.delete(id)
  return [...byId.values()]
}

// 定義の warning（台帳アセンブルが見つけた物）のあるプラグインの id（設定画面の追加プラグインの行に「定義の一部が効いていない」を出す）
export const warnedPluginsOf = (catalog: Catalog): string[] => [
  ...new Set(warningsOf(catalog).flatMap(n => (n.plugin === "" ? [] : [n.plugin]))),
]

// アンインストールで消す原本は配布元から決める。無効なプラグインの原本も対象。
export function catalogRowsOf(catalog: CoreCatalog, rows: string, plugin: string): string {
  const folders = JSON.parse(rows) as Folder[]
  if (!plugin) return JSON.stringify(catalogBooksOf(catalog, folders))
  const { books, writes } = removedCatalogRows(catalog, folders, plugin)
  return JSON.stringify({ ok: true, books, ...rowWrites(writes), ...boundRecordsOf(catalog, writes) })
}
