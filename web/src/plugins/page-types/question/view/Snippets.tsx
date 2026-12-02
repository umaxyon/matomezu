// クエスチョンのスニペット: 写させる文を 1 つずつ枠に入れ、見出し（あれば）と、文と［コピー］を並べる。文は文字どおりに見せて写す（\n も改行にしない）
import { CopyButton, EmojiText } from "../../../base/ui"
import type { QuestionSnippets } from "../fields"
import styles from "./Snippets.module.css"

export function Snippets({ snippets }: { snippets: QuestionSnippets }) {
  if (snippets.length === 0) return null
  return (
    <div className={styles.snippets}>
      {snippets.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: スニペットは id を持たず、AI が直すときは丸ごと替わる
        <section key={i} className={styles.snippet}>
          {s.label && (
            <h3 className={styles.label}>
              <EmojiText text={s.label} />
            </h3>
          )}
          <div className={styles.body}>
            <pre className={styles.text}>{s.text}</pre>
            <CopyButton text={s.text} />
          </div>
        </section>
      ))}
    </div>
  )
}
