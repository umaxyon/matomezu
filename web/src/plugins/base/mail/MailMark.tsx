// 受信トレイの行の印（スロット mail-mark のウィジェットが描く）: 短い言葉を枠で囲む。tone で枠と文字の色を変える（無ければ控えめな色）。
// 利用者に答えを求める郵便に共通の様子（未開封・回答中・完了・取り下げ）は、MailStateMark が同じ言葉と色で描く
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import own from "./Mail.module.css"

export type MailMarkTone = "accent" | "warn" | "success"

export function MailMarkLabel({ text, tone }: { text: string; tone?: MailMarkTone }) {
  return (
    <span className={own.mark} data-tone={tone}>
      {text}
    </span>
  )
}

// 利用者に答えを求める郵便の、共通の様子: まだ見ていない・答えている・済んだ・送り手が取り下げた
export type MailAnswerState = "not-opened" | "answering" | "done" | "withdrawn"

const SHOWN = {
  "not-opened": { text: "Mail not opened", tone: "warn" },
  answering: { text: "Mail answering", tone: "accent" },
  done: { text: "Mail done", tone: "success" },
  withdrawn: { text: "Mail withdrawn" },
} as const satisfies Record<
  MailAnswerState,
  { text: "Mail not opened" | "Mail answering" | "Mail done" | "Mail withdrawn"; tone?: MailMarkTone }
>

export function MailStateMark({ state }: { state: MailAnswerState }) {
  const t = useMessages(kit)
  const shown: { text: (typeof SHOWN)[MailAnswerState]["text"]; tone?: MailMarkTone } = SHOWN[state]
  return <MailMarkLabel text={t(shown.text)} tone={shown.tone} />
}
