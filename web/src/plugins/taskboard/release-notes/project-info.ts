// プロジェクト情報: プロジェクトごとのブックを置くバックヤード project-info（workKey はプロジェクト。名前はプロジェクトの名前）と、
// そのブックを書庫の画面と AI の read_folder に映すシステムフォルダ（shownUnder。list_books には出さない）。ブックの中にはリリースノートのページと、タイプが名乗ったページ（プロジェクトの管理者ノート）を置く
import type { PageTypeId } from "../../../plugin-api"
import { type Book, pagesOf } from "../../../plugin-api"
import { kit } from "../kit"
import { NOTES_READS, releaseNoteLinesOf } from "./notes"

export const PROJECT_INFO_FOLDER = kit.defineSystemFolder({
  id: "project-info",
  title: "Project info",
  holdsNothing: true,
  aiDescription: `The project info folder: a book for each project, with its release notes (see ${kit.name("release-note-write")}). Its books cannot be moved, renamed or removed.`,
})

// 中のブックのリリースノートのページの行は、そのプロジェクトのチケットから答える（notes.ts）
export const PROJECT_INFO = kit.defineBackyard({
  id: "project-info",
  shownToVisitors: true,
  shownUnder: PROJECT_INFO_FOLDER.id,
  // 管理者に参加の文で、プロジェクトごとのブックのページ（プロジェクトの管理者ノート）の名前・id・字数を渡す
  aiJoinedAdmin: "listed",
  "@matomezu/release-notes:notes": { reads: NOTES_READS, linesOf: releaseNoteLinesOf },
})

// リリースノートのページのタイプ（リリースノートのプラグインの物。id で名指す）
export const RELEASE_NOTES_TYPE = "@matomezu/release-notes:release-notes" satisfies PageTypeId

// ブックの中のリリースノートのページの id（無ければ undefined）
export function releaseNotesPageOf(book: Book): string | undefined {
  return pagesOf(book).find(p => p.type === RELEASE_NOTES_TYPE)?.id
}
