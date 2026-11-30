// 受信トレイの行の印（スロット mail-mark のウィジェットが描く）: 短い言葉を枠で囲む。tone で枠と文字の色を変える（無ければ控えめな色）
import own from "./Mail.module.css"

export type MailMarkTone = "accent" | "warn" | "success"

export function MailMarkLabel({ text, tone }: { text: string; tone?: MailMarkTone }) {
  return (
    <span className={own.mark} data-tone={tone}>
      {text}
    </span>
  )
}
