// クローズリクエスト郵便の、受信トレイの行の印: 郵便が指すクローズリクエストを読み、確認待ち・閉じた・取り下げ、のどれか（クローズリクエストは郵便より先に消えない）を出す
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { kit } from "../kit"
import { MailMarkLabel } from "../mail/MailMark"
import type { MailMarkProps } from "../mail/slots"
import { CLOSE_REQUEST, closeRequestMailOf } from "."

export function CloseRequestMark({ mail }: MailMarkProps) {
  const t = useMessages(kit)
  const id = closeRequestMailOf(mail.props)?.request
  const record = useMatomezuState(s => (id === undefined ? undefined : s.records[CLOSE_REQUEST.id]?.[id]))
  if (id === undefined) return null
  const request = CLOSE_REQUEST.record.safeParse(record).data
  if (!request) return null
  if (request.state === "asking") return <MailMarkLabel text={t("Close request asking")} tone="warn" />
  if (request.state === "closed") return <MailMarkLabel text={t("Close request closed")} tone="success" />
  return <MailMarkLabel text={t("Close request withdrawn")} />
}
