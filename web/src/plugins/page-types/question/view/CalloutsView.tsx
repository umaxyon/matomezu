// クエスチョンのコールアウト: 見せるだけの文を 1 つずつ枠に入れ、題と文を並べる（写させないので［コピー］は無い）。
// 種類ごとに帯・題・印の色を替え、地はその色を薄めて塗る。色なし plain は印を出さない。文はマークダウンで描く
import { EmojiText } from "../../../base/ui"
import type { CalloutKind, QuestionCallouts } from "../fields"
import styles from "./Callouts.module.css"
import { QuestionText } from "./QuestionText"

// 種類ごとの印の字（色なしは印なし）
const MARK: Readonly<Record<CalloutKind, string | null>> = { plain: null, info: "i", warn: "!" }

export function CalloutsView({ callouts, of }: { callouts: QuestionCallouts; of: string }) {
  if (callouts.length === 0) return null
  return (
    <div className={styles.callouts}>
      {callouts.map(c => {
        const mark = MARK[c.kind]
        return (
          <section key={c.kind} className={`${styles.callout} ${styles[c.kind]}`} data-kind={c.kind}>
            <h3 className={styles.title}>
              {mark && (
                <span className={styles.mark} aria-hidden="true">
                  {mark}
                </span>
              )}
              <EmojiText text={c.title} />
            </h3>
            <QuestionText className={styles.text} text={c.text} of={`${of}:${c.kind}`} />
          </section>
        )
      })}
    </div>
  )
}
