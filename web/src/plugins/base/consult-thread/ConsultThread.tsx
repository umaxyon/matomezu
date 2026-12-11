// 相談の並び（用語提案の語・クエスチョンのページ。プラグインにも出す）: 利用者の相談（右）と AI の答え（左に、呼ぶ側が渡す顔）を古い順に並べ、
// 答えに続きをコンソールで話すと添えてあれば、その一言を答えの下に出す。数が増えたら、枠の中でスクロールする
import type { ReactNode } from "react"
import { useMessages } from "../../../ui/i18n"
import { ImageThumbs } from "../image-attach/ui"
import { kit } from "../kit"
import { EmojiText } from "../text/EmojiText"
import styles from "./ConsultThread.module.css"

// 見せる相談 1 つ: 相談の文と画像（文も画像も無ければ pointed を出す）と、AI の答え（古い順）
export interface ThreadConsult {
  text: string
  images?: readonly string[]
  replies: readonly { text: string; continueIn?: "aiUi" }[]
}

export function ConsultThread({
  consults,
  face,
  pointed,
}: {
  consults: readonly ThreadConsult[]
  face: ReactNode // AI の答えの左に出す顔
  pointed: string // 文の無い相談（マーク）に出す文
}) {
  const t = useMessages(kit)
  if (consults.length === 0) return null
  return (
    <div className={styles.thread}>
      <h4 className={styles.label}>{t("Consultation")}</h4>
      <div className={styles.list}>
        {consults.map((c, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 同じ伝言を送り直すと、同じ id の相談が 2 つ並ぶ
          <div key={i} className={styles.consult}>
            <div className={styles.asked}>
              {c.text === "" && !c.images ? pointed : <EmojiText text={c.text} />}
              {c.images ? <ImageThumbs images={c.images} /> : null}
            </div>
            {c.replies.map((r, j) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 答えは足すだけで、並びは変わらない
              <div key={j} className={styles.answer}>
                {face}
                <div className={styles.answerText}>
                  <EmojiText text={r.text} />
                  {r.continueIn === "aiUi" && (
                    <span className={styles.goOn}>{t("💬 Let's go on talking in the console")}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
