// アーカイブの範囲（core/archive.ts）を、常駐が呼ぶ口の形にした物

import { archiveScope } from "../core/archive"
import { type ImportHere, importable, importWrites, previewTouching, type StagedArchive } from "../core/archive-import"
import { fail } from "../core/errors"
import type { Folders } from "../core/folders"
import { rowsById } from "../core/folders-unreadable"
import type { Assembled } from "../store/plugin"
import { hostSource, withKeys } from "./records"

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

// engine.ts の matomezuArchivePreview の中身: 今のフォルダの行の全部 folders と、今在るページとフォルダの id entries で、読んだアーカイブ archive を、
// 元のレコードのフィールドを edits で直して確かめた下見（core/archive-import.ts。importable と、インポートが触る物 touched を添える。レコードは常駐から引く）
export function archivePreviewOf(of: Assembled, input: string): string {
  const given = importInput(input)
  if (given === undefined) return JSON.stringify({ none: true })
  const { preview, touched } = previewTouching(of.catalog.core, given.here, given.archive, given.edits)
  return JSON.stringify({ ...preview, importable: importable(preview), touched })
}

// engine.ts の matomezuArchiveImport の中身: 下見と同じ input（と、入れ替えると決めたか replace）で、インポートで書く物（core/archive-import.ts。
// レコードに索引キーの値と探す文字を添える）。入れられなければ notImportable
export function archiveImportOf(of: Assembled, input: string): string {
  const given = importInput(input)
  if (given === undefined) return JSON.stringify({ notImportable: true })
  const out = importWrites(of.catalog.core, given.here, given.archive, given.edits, given.replace)
  if (out === "not-importable") return JSON.stringify({ notImportable: true })
  return JSON.stringify({ ...out, records: out.records.map(c => withKeys(of.catalog.core, c)) })
}

// 常駐が渡す、今のフォルダの行の全部 folders・今在るページとフォルダの id entries・読んだアーカイブ archive・直す値 edits・入れ替えるか replace
function importInput(
  input: string,
): { here: ImportHere; archive: StagedArchive; edits: Record<string, string>; replace: boolean } | undefined {
  const given = JSON.parse(input) as {
    folders: unknown[]
    entries: string[]
    archive: StagedArchive
    edits: Record<string, string>
    replace?: boolean
  }
  const source = hostSource({})
  if (!source) return undefined
  const library = { folders: Object.fromEntries(rowsById(given.folders)) as unknown as Folders }
  const entries = new Set(given.entries)
  return {
    here: { source, library, hasEntry: id => entries.has(id) },
    archive: given.archive,
    edits: given.edits,
    replace: given.replace === true,
  }
}
