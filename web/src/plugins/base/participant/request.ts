// 参加要求の中身の行（参加要求のダイアログに題と値の列で見せる）。live はその参加者の様子（知らされていなければ undefined）。long は値が長いので、題の次の行に値を書く
import type { MessageKey } from "../../../core/i18n/i18n"
import type { ParticipantLive } from "../../../store/state"
import { kit } from "../kit"
import { aiUiText, type Participant } from "."
import { shownModelText } from "./live"

type RequestRow = { label: MessageKey; value: string; long?: true }

export function requestRows(
  p: Participant,
  live: ParticipantLive | undefined,
  t: (key: MessageKey) => string,
): RequestRow[] {
  return [
    ...(p.wantedName ? [{ label: kit.message("Workroom name"), value: p.wantedName }] : []),
    { label: kit.message("AI"), value: p.ai },
    { label: kit.message("Model"), value: shownModelText(p, live) },
    { label: kit.message("Environment"), value: p.env },
    ...(p.aiUi ? [{ label: kit.message("Interface"), value: aiUiText(p.aiUi, t) }] : []),
    ...(p.adeWorkspace ? [{ label: kit.message("Workspace"), value: p.adeWorkspace, long: true as const }] : []),
    ...(p.sessionName ? [{ label: kit.message("Session"), value: p.sessionName }] : []),
  ]
}
