// アーカイブの範囲（core/archive.ts）を、常駐が呼ぶ口の形にした物

import { archiveScope } from "../core/archive"
import { fail } from "../core/errors"
import type { Folders } from "../core/folders"
import { rowsById } from "../core/folders-unreadable"
import type { Assembled } from "../store/plugin"
import { hostSource } from "./records"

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
