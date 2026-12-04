// 郵便の本文（マークダウン）: 見出しは題より小さく抑える（郵便箱の画面の届いた郵便と、送信箱のレター）
import { CompactMarkdown } from "../markdown/CompactMarkdown"
import styles from "./MailboxView.module.css"

export function MailBody({ text, of }: { text: string; of: string }) {
  return <CompactMarkdown className={styles.body} text={text} of={of} onSkin />
}
