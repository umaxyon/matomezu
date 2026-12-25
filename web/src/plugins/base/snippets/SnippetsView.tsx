// スニペットを並べる: 写させる文を 1 つずつ枠に入れ、見出し（あれば）と、文と［コピー］を並べる。文は文字どおりに見せて写す（\n も改行にしない）。
// id を持つスニペットには、鳥ツールで伝言やマークを付けられる
import { useAnchorRef } from "../stand/anchor-context"
import { EmojiText } from "../text/EmojiText"
import { CopyButton } from "../window-io/CopyButton"
import styles from "./Snippets.module.css"
import type { Snippets } from "./snippets"

export function SnippetsView({ snippets }: { snippets: Snippets }) {
  const anchor = useAnchorRef()
  if (snippets.length === 0) return null
  return (
    <div className={styles.snippets}>
      {snippets.map((s, i) => (
        <section key={s.id ?? i} ref={s.id === undefined ? undefined : anchor(s.id)} className={styles.snippet}>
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
