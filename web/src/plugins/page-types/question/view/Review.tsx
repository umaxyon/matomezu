// クエスチョンのビューの、送る前の確かめ（Review）: 問いごとの答えを 1 行ずつ並べ、押すとその問いに戻る。［サブミット］で答えを送る

import { useActions, useAllowedOn, useCommand, useMessages, usePluginState } from "../../../../plugin-api/ui"
import { type AnswerSheet, consultStage, NO_CONSULT, sheetTakesAnswers } from "../../../base"
import { ActionButton, useCanSend, useLandmarkRef, useSubmitAnswers, useWindowOnlyWrites } from "../../../base/ui"
import { IMAGES_PUTTING, puttingIn } from "../images-putting"
import { kit } from "../kit"
import { QUESTION_SUBMIT_LANDMARK } from "../press-landmarks"
import { answerIn, choicesOf } from "../question"
import type { QuestionBinder } from "./Asked"
import { answered, pickAgain } from "./answered"
import { ConsultingBand } from "./Consulting"
import { PAGE_OPEN, SETTLE, TOUR_SUBMIT } from "./ids"
import styles from "./QuestionView.module.css"

// 送る前の確かめ: 問いごとに 1 行（押すとその問いに戻る）。答えていない問いは薄く出し、そのまま送れる
export function Review({
  book,
  binder,
  sheet,
  back,
}: {
  book: string
  binder: QuestionBinder
  sheet: AnswerSheet
  back: () => void
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const openPage = useCommand(PAGE_OPEN)
  const submit = useSubmitAnswers()
  // 問うた AI に相談している間と、選び直す問いがある間と、答えの画像を置き場に置き終えるまでは、サブミットできない（答えずに閉じるはできる）
  const again = binder.pages.some(p => pickAgain(p, sheet.answers[p.id]))
  const imagesPutting = usePluginState(kit, IMAGES_PUTTING)
  const putting = puttingIn(imagesPutting, sheet.id, binder.pages)
  const windowOnly = useWindowOnlyWrites()
  const settles = useAllowedOn(SETTLE, { sheet: sheet.id, book, outcome: "submitted" }).ok
  const submitsInWindow = useAllowedOn(TOUR_SUBMIT, { sheet: sheet.id, book }).ok
  const canSubmit = (windowOnly ? submitsInWindow : settles) && sheetTakesAnswers(sheet) && !again && !putting
  const canSend = useCanSend()
  const toSubmit = useLandmarkRef<HTMLButtonElement>(QUESTION_SUBMIT_LANDMARK.id)
  // 使い方のツアーの間は、答えずに閉じられない（ツアーを終えれば、シートごと消える）
  const canCancel = useAllowedOn(SETTLE, { sheet: sheet.id, book, outcome: "cancelled" }).ok && !windowOnly
  return (
    <>
      <div className={styles.main}>
        {consultStage(sheet) !== NO_CONSULT && <ConsultingBand sheet={sheet} />}
        <h2 className={styles.title}>{t("Check your answers")}</h2>
        <p className={styles.hint}>{t("Press a row to go back to its question")}</p>
        <ul className={styles.review}>
          {binder.pages.map(p => {
            const answer = answerIn(sheet.answers[p.id])
            const labels = (choicesOf(p)?.options ?? []).filter(o => answer.chosen?.includes(o.id)).map(o => o.label)
            const none = !answered(answer)
            const gone = pickAgain(p, answer)
            const count = answer.images?.length ?? 0
            const said =
              answer.text && labels.length > 0
                ? t("{chosen} “{text}”", { chosen: labels.join(t(", ")), text: answer.text })
                : answer.text
                  ? t("“{text}”", { text: answer.text })
                  : labels.join(t(", "))
            const images = count > 0 ? t("Images: {count}", { count }) : ""
            const adding = puttingIn(imagesPutting, sheet.id, [p]) ? t("Adding images…") : ""
            // 足している間は「答えていない」と出さない（置き終えれば答えになる）
            const state = gone ? t("⚠ Pick again") : none && !adding ? t("Not answered") : ""
            const parts = state ? [state, adding] : [said, images, adding]
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className={styles.row}
                  data-unanswered={none || undefined}
                  data-pick-again={gone || undefined}
                  onClick={() => {
                    back()
                    openPage.run(p.id)
                  }}
                >
                  <span className={styles.rowMark} aria-hidden="true">
                    {none || gone ? "" : "✓"}
                  </span>
                  <span className={styles.rowTitle}>{p.title}</span>
                  <span className={styles.rowEdit}>{none ? t("Answer") : t("Edit")}</span>
                  <span className={styles.rowAnswer}>{parts.filter(Boolean).join(t(", "))}</span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
      <footer className={styles.buttons}>
        <ActionButton
          danger
          disabled={!canCancel || !canSend}
          onClick={() => actions.perform(SETTLE, { sheet: sheet.id, book, outcome: "cancelled" })}
        >
          {t("Close without answering")}
        </ActionButton>
        <div className={styles.onward}>
          <ActionButton onClick={back}>{t("Back")}</ActionButton>
          <ActionButton
            ref={toSubmit}
            primary
            disabled={!canSubmit || !canSend}
            onClick={() =>
              submit(
                sheet.id,
                book,
                binder.pages.map(p => p.id),
              )
            }
          >
            {t("Submit")}
          </ActionButton>
        </div>
      </footer>
    </>
  )
}
