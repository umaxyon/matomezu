// クローズリクエスト郵便の、受信トレイの行の印: 郵便が指すクローズリクエストを読み、確認待ち・OK・閉じた・取り下げ、のどれか（クローズリクエストは郵便より先に消えない）を出す
import { useMessages } from "../../../ui/i18n"
import { useMatomezuState } from "../../../ui/store-context"
import { kit } from "../kit"
import { MailMarkLabel, type MailMarkTone } from "../mail/MailMark"
import type { MailMarkProps } from "../mail/slots"
import { CLOSE_REQUEST, type CloseRequest, closeRequestMailOf } from "."

// 状態ごとの言葉と色（言葉は、選んだ郵便の下の行の札も使う）
export const CLOSE_REQUEST_SHOWN = {
  asking: { text: "Close request asking", tone: "warn" },
  okayed: { text: "Close request okayed", tone: "accent" },
  closed: { text: "Close request closed", tone: "success" },
  withdrawn: { text: "Close request withdrawn", tone: undefined },
} as const satisfies Record<CloseRequest["state"], { text: string; tone: MailMarkTone | undefined }>

export function CloseRequestMark({ mail }: MailMarkProps) {
  const t = useMessages(kit)
  const id = closeRequestMailOf(mail.props)?.request
  const record = useMatomezuState(s => (id === undefined ? undefined : s.records[CLOSE_REQUEST.id]?.[id]))
  if (id === undefined) return null
  const request = CLOSE_REQUEST.record.safeParse(record).data
  if (!request) return null
  const shown = CLOSE_REQUEST_SHOWN[request.state]
  return <MailMarkLabel text={t(shown.text)} tone={shown.tone} />
}
