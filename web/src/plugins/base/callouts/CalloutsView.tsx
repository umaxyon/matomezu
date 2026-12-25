// コールアウトを並べる: 見せるだけの文を 1 つずつ枠に入れ、題と文を並べる（写させないので［コピー］は無い）。
// 種類ごとに帯・題・印の色を替え、地はその色を薄めて塗る。色なし plain は印を出さない。文はマークダウンで描く。id を持つコールアウトには、鳥ツールで伝言やマークを付けられる
import { CompactMarkdown } from "../markdown/CompactMarkdown"
import { useAnchorRef } from "../stand/anchor-context"
import { EmojiText } from "../text/EmojiText"
import styles from "./Callouts.module.css"
import type { CalloutKind, Callouts } from "./callouts"

// 種類ごとの印の字（色なしは印なし）
const MARK: Readonly<Record<CalloutKind, string | null>> = { plain: null, info: "i", warn: "!" }

// of は読む物（郵便・ページなど）の id。onSkin は CompactMarkdown の物（ページの上なら色だけの "colors"）
export function CalloutsView({ callouts, of, onSkin }: { callouts: Callouts; of: string; onSkin: true | "colors" }) {
  const anchor = useAnchorRef()
  if (callouts.length === 0) return null
  return (
    <div className={styles.callouts}>
      {callouts.map(c => {
        const mark = MARK[c.kind]
        return (
          <section
            key={c.kind}
            ref={c.id === undefined ? undefined : anchor(c.id)}
            className={`${styles.callout} ${styles[c.kind]}`}
            data-kind={c.kind}
          >
            <h3 className={styles.title}>
              {mark && (
                <span className={styles.mark} aria-hidden="true">
                  {mark}
                </span>
              )}
              <EmojiText text={c.title} />
            </h3>
            <CompactMarkdown className={styles.text} text={c.text} of={`${of}:${c.kind}`} onSkin={onSkin} />
          </section>
        )
      })}
    </div>
  )
}
