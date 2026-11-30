// クエスチョンのページ 1 枚とその答えを、読むだけに縮めて描くビュー（taskboard のチケットスクリーンの右の枠が、プレゼンテーションのビューの定義の taskboard の拡張ポイント answer-view で並べる）:
// 名前・質問文・選択肢（選んだ物に印、推しには ★。問い直しで無くなった選択肢を選んでいれば、その印を薄く）・図（小さく）・書いた文。答えていなければ、全体を薄くして「答えていない」
import type { ItemPage } from "../../../../plugin-api"
import { useMessages } from "../../../../plugin-api/ui"
import { NO_ANSWER } from "../../../base"
import { ScrapView } from "../../../base/ui"
import { kit } from "../kit"
import { answerIn, choicesOf, questionOf, SCRAP_BOX } from "../question"
import styles from "./QuestionAnswer.module.css"
import { QuestionText } from "./QuestionText"

export function QuestionAnswer({ page, answer }: { page: ItemPage; answer: unknown }) {
  const t = useMessages(kit)
  const given = answerIn(answer === NO_ANSWER ? undefined : answer)
  const choices = choicesOf(page)
  const scrap = (page.items ?? []).find(i => i.item === SCRAP_BOX)
  const options = choices?.options ?? []
  const gone = (given.chosen ?? []).filter(id => !options.some(o => o.id === id))
  const none = (given.chosen ?? []).length === 0 && !given.text
  return (
    <div className={styles.answer} data-unanswered={none || undefined}>
      <div className={styles.head}>
        <span className={styles.title}>{page.title}</span>
        {none && <span className={styles.none}>{t("Not answered")}</span>}
      </div>
      <QuestionText className={styles.text} text={questionOf(page)} />
      {options.length > 0 && (
        <ul className={styles.choices}>
          {options.map(o => (
            <li key={o.id} className={styles.choice} data-chosen={given.chosen?.includes(o.id) || undefined}>
              <span className={styles.mark} data-pick={choices?.pick} aria-hidden="true" />
              {o.label}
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
          <ScrapView scrap={scrap.props as Parameters<typeof ScrapView>[0]["scrap"]} />
        </div>
      )}
      {given.text && <p className={styles.written}>{t("“{text}”", { text: given.text })}</p>}
    </div>
  )
}
