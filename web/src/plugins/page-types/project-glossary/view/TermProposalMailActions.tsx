// 用語提案郵便の下の行の［開く］: そのプロジェクトのスクリーン「用語提案」を開く（形の合わない郵便には出さない）。
// 郵便は行き先を持たないので、行き先を見た時点は付かない
import { useMessages } from "../../../../plugin-api/ui"
import { ActionButton, type MailActionsProps } from "../../../base/ui"
import { kit } from "../kit"
import { termProposalMailOf } from "../proposal-mail"
import { useOpenProposals } from "./use-glossary"

export function TermProposalMailActions({ mail }: MailActionsProps) {
  const t = useMessages(kit)
  const openProposals = useOpenProposals()
  const p = termProposalMailOf(mail.props)
  if (!p) return null
  return (
    <ActionButton primary onClick={() => openProposals(p.project)}>
      {t("Open")}
    </ActionButton>
  )
}
