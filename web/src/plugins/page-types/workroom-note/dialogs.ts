// ノートの行を書くダイアログ: 足す（line が無い）か、行 line を直す。to は書く先（ワークルームのノートならワークルーム、管理者が替わっても渡るノートならそのページ）、
// book はノートのページの在るブック、kind は開いたノートの区分
import { kit } from "./kit"
import type { NoteKind } from "./note"

export interface LineDialogArgs {
  to: { workroom: string } | { page: string }
  book: string
  kind: NoteKind
  line?: string
}

export const NOTE_LINE_DIALOG = kit.defineDialogWith<LineDialogArgs>()({ id: "note-line", title: "Workroom note line" })
