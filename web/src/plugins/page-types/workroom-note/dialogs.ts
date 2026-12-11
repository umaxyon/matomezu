// ノートの行を書くダイアログ: 足す（line が無い）か、行 line を直す。to は書く先（ワークルームのノートならワークルーム、管理者が替わっても渡るノートならそのページ）、
// book はノートのページの在るブック、kind は開いたノートの区分
import type { SubjectId } from "../../../plugin-api"
import { SHOWN_KINDS } from "../../../plugin-api"
import { kit } from "./kit"
import { NOTE_LINE } from "./line"
import type { NoteKind } from "./note"

// ワークルームの対象の定義の id（base の定義。ほかのプラグインの物なので、名前で書く）
const WORKROOM_SUBJECT = "@matomezu/base:workroom" satisfies SubjectId

export interface LineDialogArgs {
  to: { workroom: string } | { page: string }
  book: string
  kind: NoteKind
  line?: string
}

export const NOTE_LINE_DIALOG = kit.defineDialogWith<LineDialogArgs>()({
  id: "note-line",
  title: "Workroom note line",
  content: a =>
    a.line !== undefined
      ? { kind: NOTE_LINE.id, id: a.line }
      : "page" in a.to
        ? { kind: SHOWN_KINDS.page, id: a.to.page }
        : { kind: WORKROOM_SUBJECT, id: a.to.workroom },
})
