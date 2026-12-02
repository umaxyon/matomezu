// 郵便の本文（マークダウン）: 見出しは題より小さく抑える（郵便箱の画面の届いた郵便と、送信箱のレター）
import type { CSSProperties } from "react"
import { useUserSetting } from "../../../ui/view-hooks"
import { MarkdownDocumentView } from "../markdown/MarkdownDocumentView"
import { markdownDocumentOnSkin } from "../markdown/on-skin"
import { SOFT_BREAK, softBreakOf } from "../markdown/soft-break"
import { useMarkdownDocument } from "../markdown/use-markdown-document"
import styles from "./MailboxView.module.css"

const BODY_HEADINGS = {
  "--markdown-h1-size": "1.15em",
  "--markdown-h2-size": "1.1em",
  "--markdown-h3-size": "1.05em",
} as CSSProperties

export function MailBody({ text, of }: { text: string; of: string }) {
  const document = useMarkdownDocument(text, of)
  const softBreak = softBreakOf(useUserSetting(SOFT_BREAK.id))
  return (
    <div className={styles.body} style={{ ...markdownDocumentOnSkin(), ...BODY_HEADINGS }}>
      <MarkdownDocumentView document={document} softBreak={softBreak} />
    </div>
  )
}
