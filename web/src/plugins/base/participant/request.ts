// 参加要求の中身の行（参加要求のダイアログに題と値の列で見せる）。long は値が長いので、題の次の行に値を書く
import type { MessageKey } from "../../../core/i18n/i18n"
import { kit } from "../kit"
import { aiUiText, type Participant } from "."

export type RequestRow = { label: MessageKey; value: string; long?: true }

export function requestRows(p: Participant, t: (key: MessageKey) => string): RequestRow[] {
  return [
    ...(p.wantedName ? [{ label: kit.message("Workroom name"), value: p.wantedName }] : []),
    { label: kit.message("AI"), value: p.ai },
    { label: kit.message("Model"), value: p.model },
    { label: kit.message("Environment"), value: p.env },
    ...(p.aiUi ? [{ label: kit.message("Interface"), value: aiUiText(p.aiUi, t) }] : []),
    ...(p.adeWorkspace ? [{ label: kit.message("Workspace"), value: p.adeWorkspace, long: true as const }] : []),
    ...(p.sessionName ? [{ label: kit.message("Session"), value: p.sessionName }] : []),
  ]
}
