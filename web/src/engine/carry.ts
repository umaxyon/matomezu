// 郵便添付の中身をまとめる（plugins/base/mail/carry.ts の packedForMail）。書く人の画面が頼み、常駐が置き場に入れる
import type { CoreCatalog } from "../core/core-catalog"
import type { Folders, Pages } from "../core/folders"
import { rowsById } from "../core/folders-unreadable"
import { packedForMail } from "../plugins/base"

// engine.ts の matomezuPackedForMail の中身。input は、書庫のフォルダの行の全部 folders と、要るページの行 pages と、まとめる物 entry と、もう頼んだ物 asked
export function packedForMailLine(catalog: CoreCatalog, input: string): string {
  const given = JSON.parse(input) as { pages: unknown[]; folders: unknown[]; entry: string; asked: string[] }
  const library = {
    pages: Object.fromEntries(rowsById(given.pages)) as unknown as Pages,
    folders: Object.fromEntries(rowsById(given.folders)) as unknown as Folders,
  }
  return JSON.stringify(packedForMail(catalog, library, given.entry, given.asked))
}
