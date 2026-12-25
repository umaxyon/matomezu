// 郵便箱の画面の下の行（スロット mail-actions のウィジェットが描く）で、ボタンの上に説明も描く種類の包み。
// 下の行は見える所の下の端に留まるが、説明は背が高くて題と本文を隠すので、この包みがあれば留めない（MailboxView.module.css）。留めるボタンは、種類が自分で留める
import type { ReactNode } from "react"

export function MailDetails({ className, children }: { className?: string | undefined; children: ReactNode }) {
  return (
    <div className={className} data-mail-details>
      {children}
    </div>
  )
}
