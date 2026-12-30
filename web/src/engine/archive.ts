// アーカイブの範囲（core/archive.ts）を、常駐が呼ぶ口の形にした物

import { archiveScope } from "../core/archive"
import {
  booksUsingAssets,
  type ImportHere,
  importable,
  importPreview,
  importWrites,
  type StagedArchive,
  type StagedFound,
  type StagedRow,
  stagedBooks,
  stagedPages,
  stagedRecords,
  stagedScope,
} from "../core/archive-import"
import { fail } from "../core/errors"
import type { Folders, WorkKey } from "../core/folders"
import { rowsById } from "../core/folders-unreadable"
import type { RecordSource } from "../core/record-source"
import type { Assembled } from "../store/plugin"
import { hostHasPage, hostSource, hostSourceOrEmpty, withKeys } from "./records"
import { parseOr } from "./wire"

// engine.ts の matomezuArchiveScope の中身: フォルダの行の全部 folders から、種類 subject の id のレコードのアーカイブの範囲を組む（レコードは常駐から引く）。
// 種類がアーカイブの元にならない（archive を書いていない）なら notArchived、元のレコードが無ければ none。消えた先の片付けの形が種類の形に合わなければ投げる
export function archiveScopeOf(of: Assembled, folders: string, subject: string, id: string): string {
  if (of.catalog.core.subjects.get(subject)?.archive === undefined) return JSON.stringify({ notArchived: true })
  const source = hostSource({})
  if (!source || source.byId(subject, id) === undefined) return JSON.stringify({ none: true })
  const library = { folders: Object.fromEntries(rowsById(JSON.parse(folders) as unknown[])) as unknown as Folders }
  const out = archiveScope(of.catalog.core, source, library, { subject, id })
  if ("wrongShape" in out) fail("E338", { subject: out.wrongShape })
  return JSON.stringify(out)
}

// ホストが置いた、読んだアーカイブのレコードを引く口（常駐がアーカイブを確かめる間だけ答える）: 確かめた 1 件（無ければ空の文字）・条件に合うかもしれない物（id → レコードの JSON）・
// レコードがアーカイブに在るか
const stagedRecordsOf = globalThis as {
  matomezuStagedRecord?: (subject: string, id: string) => string
  matomezuStagedFind?: (subject: string, where: string) => string
  matomezuStagedHas?: (subject: string, id: string) => boolean
}

// ホストが置いた、レコードが今在るかを引く口（中身を開けない）
const hostHasRecordOf = globalThis as { matomezuHostHasRecord?: (subject: string, id: string) => boolean }

function stagedSource(): RecordSource {
  const { matomezuStagedRecord: one, matomezuStagedFind: find } = stagedRecordsOf
  return {
    byId: (subject, id) => parseOr(one?.(subject, id) ?? ""),
    candidates: (subject, where) =>
      (parseOr(find?.(subject, JSON.stringify(where)) ?? "") ?? {}) as Readonly<Record<string, unknown>>,
  }
}

// engine.ts の matomezuArchiveStagedRecords の中身: 読んだレコードの一部 rows を確かめ、本文に索引キーの値と探す文字を添える
export function archiveStagedRecordsOf(of: Assembled, input: string): string {
  const given = JSON.parse(input) as { root: WorkKey; edits: Record<string, string>; rows: StagedRow[] }
  const has = (key: WorkKey) => stagedRecordsOf.matomezuStagedHas?.(key.subject, key.id) === true
  const { rows, found } = stagedRecords(of.catalog.core, given.root, given.edits, given.rows, has)
  const keyed = rows.map((r, i) => {
    const { subject = "", id = "" } = given.rows[i] ?? {}
    return { ...withKeys(of.catalog.core, { subject, id, record: r.body }), before: r.before, outside: r.outside }
  })
  return JSON.stringify({ rows: keyed, ...found })
}

// engine.ts の matomezuArchiveStagedPages の中身: 読んだページ pages と、それを入れているフォルダの行 folders を確かめる（bodies は、受けたページの本文）
export function archiveStagedPagesOf(of: Assembled, input: string): string {
  const given = JSON.parse(input) as { pages: { id: string; body: unknown }[]; folders: unknown[] }
  const found = stagedPages(of.catalog.core, given.pages, given.folders)
  return JSON.stringify({ bodies: given.pages.map(p => p.body), ...found })
}

// engine.ts の matomezuArchiveStagedBooks の中身: ブックごとの、中のページとフォルダの id（folders は、受けたフォルダの本文）
export function archiveStagedBooksOf(input: string): string {
  const given = JSON.parse(input) as Pick<StagedArchive, "books" | "folders">
  const { rows, found } = stagedBooks(given)
  return JSON.stringify({ rows, folders: given.folders.map(f => f.body), ...found })
}

// engine.ts の matomezuArchiveBooksUsing の中身: アセット assets を指すレコード records とページ pages のあるブックの題名
export function archiveBooksUsingOf(of: Assembled, input: string): string {
  const { assets, books, folders, records, pages } = JSON.parse(input) as Pick<StagedArchive, "books" | "folders"> & {
    assets: string[]
    records: StagedRow[]
    pages: { id: string; body: unknown }[]
  }
  return JSON.stringify(booksUsingAssets(of.catalog.core, { books, folders }, { records, pages }, assets))
}

// engine.ts の matomezuArchiveStagedScope の中身: アーカイブの中身が、中身だけで組んだ範囲と同じか
export function archiveStagedScopeOf(of: Assembled, input: string): string {
  const given = JSON.parse(input) as Omit<StagedArchive, "source">
  return JSON.stringify(stagedScope(of.catalog.core, { ...given, source: stagedSource() }))
}

// engine.ts の matomezuArchivePreview の中身: 確かめたアーカイブ archive と、その結果 found を、今のフォルダの行の全部 folders と今の物で確かめた下見と、
// 入れ替えるときの今の範囲 now（core/archive-import.ts。レコードとページの在る無しは常駐から引く）
export function archivePreviewOf(of: Assembled, input: string): string {
  const { here, archive, found } = importInput(input)
  const { preview, now } = importPreview(of.catalog.core, here, archive, found)
  return JSON.stringify({ preview: { ...preview, importable: importable(preview) }, now })
}

// engine.ts の matomezuArchiveImport の中身: 下見と同じ input（と、入れ替えると決めたか replace）で、インポートで書く物（core/archive-import.ts。
// レコードに索引キーの値と探す文字を添える）と、入れ替えるときの今の範囲 now。入れられなければ notImportable
export function archiveImportOf(of: Assembled, input: string): string {
  const { here, archive, found, replace } = importInput(input)
  const out = importWrites(of.catalog.core, here, archive, found, replace)
  if (out === "not-importable") return JSON.stringify({ notImportable: true })
  const { writes, now } = out
  return JSON.stringify({ ...writes, records: writes.records.map(c => withKeys(of.catalog.core, c)), now })
}

// 常駐が渡す、今のフォルダの行の全部 folders・確かめたアーカイブ archive（レコードは常駐から引く）と、その結果 found・入れ替えるか replace
function importInput(input: string): {
  here: ImportHere
  archive: StagedArchive
  found: StagedFound
  replace: boolean
} {
  const given = JSON.parse(input) as {
    folders: unknown[]
    archive: Omit<StagedArchive, "source">
    found: StagedFound
    replace?: boolean
  }
  const library = { folders: Object.fromEntries(rowsById(given.folders)) as unknown as Folders }
  const hasPage = hostHasPage()
  return {
    here: {
      source: hostSourceOrEmpty(),
      library,
      hasEntry: id => id in library.folders || hasPage?.(id) === true,
      hasRecord: (subject, id) => hostHasRecordOf.matomezuHostHasRecord?.(subject, id) === true,
    },
    archive: { ...given.archive, source: stagedSource() },
    found: given.found,
    replace: given.replace === true,
  }
}
