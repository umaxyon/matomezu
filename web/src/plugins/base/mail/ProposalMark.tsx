// 変更提案郵便の、受信トレイの行の印: 反映した・失敗したら、そう添える（どちらでもなければ描かない）
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import { MailMarkLabel } from "./MailMark"
import { proposalOf } from "./proposal-props"
import type { MailMarkProps } from "./slots"

export function ProposalMark({ mail }: MailMarkProps) {
  const t = useMessages(kit)
  const p = proposalOf(mail)
  if (p?.appliedAt) return <MailMarkLabel text={t("Applied")} />
  if (p?.failedAt) return <MailMarkLabel text={t("Could not apply")} />
  return null
}
