// クエスチョンのビューの、問うた AI への相談: 相談している間の帯（ConsultingBand）と、問いへの相談と AI の答えの並び（PageConsults）
import { useActions, useAllowedOn, useMessages } from "../../../../plugin-api/ui"
import { type AnswerSheet, consultStage, NO_CONSULT } from "../../../base"
import { ConsultThread } from "../../../base/ui"
import { kit } from "../kit"
import { CONSULT_STOP } from "./ids"
import { AskerFace } from "./QuestionAsker"
import styles from "./QuestionView.module.css"

// 問うた AI に相談している間の帯: 答えられないことを段ごとの文で出し（AI が読む前・読んだ後・コンソールで話している）、利用者が外すボタンを添える
// （答えを待つ間は「頼むのをやめる」、コンソールで話している間は「答えに戻る」。押すと、すぐ答えられる形に戻る）
export const STAGE_TEXT = {
  asked: kit.message("🐦 You asked the AI. You can answer when it answers"),
  seen: kit.message("🐦 The AI read it. You can answer when it answers"),
  talking: kit.message("🐦 You are talking with the AI in the console. You can answer when you are done"),
} as const

export function ConsultingBand({ sheet }: { sheet: AnswerSheet }) {
  const t = useMessages(kit)
  const actions = useActions()
  const canStop = useAllowedOn(CONSULT_STOP, {}, { record: sheet.id }).ok
  const stage = consultStage(sheet)
  if (stage === NO_CONSULT) return null
  return (
    <p className={styles.consulting} role="status">
      <span className={styles.consultingText}>{t(STAGE_TEXT[stage])}</span>
      <button
        type="button"
        className={styles.consultingStop}
        disabled={!canStop}
        onClick={() => actions.perform(CONSULT_STOP, {}, { record: sheet.id })}
      >
        {t(stage === "talking" ? "Back to answering" : "Stop asking")}
      </button>
    </p>
  )
}

// クエスチョンのページ page への相談と、問うた AI の答えの並び（利用者がやめた相談も残す）
export function PageConsults({ sheet, page }: { sheet: AnswerSheet; page: string }) {
  const t = useMessages(kit)
  const consults = (sheet.consults ?? [])
    .filter(c => c.page === page)
    .map(c => ({ text: c.text, ...(c.images ? { images: c.images } : {}), replies: c.replies ?? [] }))
  return (
    <ConsultThread
      consults={consults}
      face={<AskerFace workroom={sheet.workroom} />}
      pointed={t("(Pointed at this question)")}
    />
  )
}
