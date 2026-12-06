// クエスチョンのページ 1 枚とその答えを、読むだけに縮めて描くビュー（チケットスクリーンの右の枠と控えのダイアログが、プレゼンテーションのビューの定義の base の拡張ポイント answerView で並べる）:
// 名前・質問文（マークダウン。題と文は字を選べる）・選択肢（選んだ物に印、推しには ★。問い直しで無くなった選択肢を選んでいれば、その印を薄く）・図（小さく）・書いた文・添えた画像（押すと大きく見る）。答えていなければ、全体を薄くして「答えていない」
import type { ItemPage } from "../../../../plugin-api"
import { useMessages } from "../../../../plugin-api/ui"
import { NO_ANSWER } from "../../../base"
import { EmojiText, ImageThumbs } from "../../../base/ui"
import { kit } from "../kit"
import { answerIn, choicesOf, questionOf, scrapOf } from "../question"
import { answered } from "./answered"
import { FittedScrap } from "./FittedScrap"
import styles from "./QuestionAnswer.module.css"
import { QuestionText } from "./QuestionText"

export function QuestionAnswer({ page, answer }: { page: ItemPage; answer: unknown }) {
  const t = useMessages(kit)
  const given = answerIn(answer === NO_ANSWER ? undefined : answer)
  const choices = choicesOf(page)
  const scrap = scrapOf(page)
  const options = choices?.options ?? []
  const gone = (given.chosen ?? []).filter(id => !options.some(o => o.id === id))
  const none = !answered(given)
  return (
    <div className={styles.answer} data-unanswered={none || undefined}>
      <div className={styles.head}>
        <span className={styles.title}>
          <EmojiText text={page.title} />
        </span>
        {none && <span className={styles.none}>{t("Not answered")}</span>}
      </div>
      <QuestionText className={styles.text} text={questionOf(page)} of={page.id} onSkin />
      {options.length > 0 && (
        <ul className={styles.choices}>
          {options.map(o => (
            <li key={o.id} className={styles.choice} data-chosen={given.chosen?.includes(o.id) || undefined}>
              <span className={styles.mark} data-pick={choices?.pick} aria-hidden="true" />
              <EmojiText text={o.label} />
              {o.recommended && <span className={styles.recommended}>★</span>}
            </li>
          ))}
          {gone.length > 0 && (
            <li className={styles.choice} data-chosen data-gone>
              <span className={styles.mark} data-pick={choices?.pick} aria-hidden="true" />
              {t("A choice no longer asked")}
            </li>
          )}
        </ul>
      )}
      {scrap && (
        <div className={styles.scrap}>
          <FittedScrap scrap={scrap} />
        </div>
      )}
      {given.text && <p className={styles.written}>{t("“{text}”", { text: given.text })}</p>}
      {given.images && <ImageThumbs images={given.images} />}
    </div>
  )
}
