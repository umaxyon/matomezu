// ノートのページのビュー（NoteView.tsx）と、行を書くダイアログ（LineDialog.tsx）
import type { PresentationViewDef } from "../../../../plugin-api/ui"
import { LineDialog } from "./LineDialog"
import { NoteView } from "./NoteView"

export const NOTE_VIEW = { view: NoteView } as const satisfies PresentationViewDef
export const NOTE_LINE_DIALOG_VIEW = LineDialog
