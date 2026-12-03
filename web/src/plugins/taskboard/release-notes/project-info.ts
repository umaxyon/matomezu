// プロジェクト情報: プロジェクトごとのブックを置くバックヤード project-info（workKey はプロジェクト。名前はプロジェクトの名前）と、
// そのブックを書庫の画面と AI の read_folder に映すシステムフォルダ（shownUnder。list_books には出さない）。ブックの中にはリリースノートのページを置く（あとでほかの情報のページも置ける）
import { kit } from "../kit"
import { NOTES_READS, releaseNoteLinesOf } from "./notes"

export const PROJECT_INFO_FOLDER = kit.defineSystemFolder({
  id: "project-info",
  title: "Project info",
  holdsNothing: true,
  aiDescription:
    "The project info folder: a book for each project, with its release notes (see release-note-write). Nothing can be put in it; its books cannot be moved, renamed or removed. " +
    "read_page of a release notes page gives its lines in drawn, by day (the host's date, newest first): [{date, lines, groups: [{name, lines}]}], " +
    "a line being {id (the ticket's id), time, label, text}. With outline, drawn is [{date, count, ids}]; with item (a line's id), that one line.",
})

// 中のブックのリリースノートのページの行は、そのプロジェクトのチケットから答える（notes.ts）
export const PROJECT_INFO = kit.defineBackyard({
  id: "project-info",
  shownToVisitors: true,
  shownUnder: PROJECT_INFO_FOLDER.id,
  "@matomezu/release-notes:notes": { reads: NOTES_READS, linesOf: releaseNoteLinesOf },
})

// リリースノートのページのタイプ（リリースノートのプラグインの物。id で名指す）
export const RELEASE_NOTES_TYPE = "@matomezu/release-notes:release-notes"
