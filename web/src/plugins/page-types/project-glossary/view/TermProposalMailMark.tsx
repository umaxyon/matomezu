// 用語提案郵便の、受信トレイの行の印: 郵便に持つ様子（未開封・回答中・完了・取り下げ）を、郵便に共通の言葉で出す。
// 未開封・回答中のまま提案が無ければ（仕組みが提案を消した）、提案が消えたと出す
import { NO_RECORD } from "../../../../plugin-api"
import { useMessages, useRecord } from "../../../../plugin-api/ui"
import { MailMarkLabel, type MailMarkProps, MailStateMark } from "../../../base/ui"
import { kit } from "../kit"
import { TERM_PROPOSAL } from "../proposal"
import { termProposalMailOf, termProposalMailState } from "../proposal-mail"

export function TermProposalMailMark({ mail }: MailMarkProps) {
  const t = useMessages(kit)
  const p = termProposalMailOf(mail.props)
  const proposal = useRecord(TERM_PROPOSAL.id, p?.proposal ?? "-")
  if (!p) return null
  const state = termProposalMailState(p, proposal !== NO_RECORD)
  return state === "gone" ? (
    <MailMarkLabel text={t("Term proposal gone")} />
  ) : (
    <MailStateMark state={state === "decided" ? "done" : state} />
  )
}
