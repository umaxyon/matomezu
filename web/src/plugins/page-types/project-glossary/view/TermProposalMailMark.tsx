// 用語提案郵便の、受信トレイの行の印: 郵便に持つ様子（未開封・回答中・完了・取り下げ）を、郵便に共通の言葉で出す。
// 未開封・回答中のまま提案が無ければ（仕組みが提案を消した）、提案が消えたと出す
import { NO_RECORD } from "../../../../plugin-api"
import { useMessages, useRecord } from "../../../../plugin-api/ui"
import { MailMarkLabel, type MailMarkProps, MailStateMark } from "../../../base/ui"
import { kit } from "../kit"
import { TERM_PROPOSAL } from "../proposal"
import { type TermProposalMailProps, termProposalMailOf, termProposalMailState } from "../proposal-mail"

export function TermProposalMailMark({ mail }: MailMarkProps) {
  const p = termProposalMailOf(mail.props)
  return p ? <ProposalStateMark mail={p} /> : null
}

// 用語提案郵便 mail の様子の印（提案が消えていれば、その旨）
function ProposalStateMark({ mail: p }: { mail: TermProposalMailProps }) {
  const t = useMessages(kit)
  const proposal = useRecord(TERM_PROPOSAL.id, p.proposal)
  const state = termProposalMailState(p, proposal !== NO_RECORD)
  return state === "gone" ? (
    <MailMarkLabel text={t("Term proposal gone")} />
  ) : (
    <MailStateMark state={state === "decided" ? "done" : state} />
  )
}
