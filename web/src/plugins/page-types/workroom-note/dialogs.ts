// ノートの行を書くダイアログ: 足す（line が無い）か、行 line を直す。workroom は書くノートのワークルーム、book はそのワーカーブック、kind は開いたノートの区分
import { kit } from "./kit"
import type { NoteKind } from "./note"

export interface LineDialogArgs {
  workroom: string
  book: string
  kind: NoteKind
  line?: string
}

export const NOTE_LINE_DIALOG = kit.defineDialogWith<LineDialogArgs>()({ id: "note-line" })
