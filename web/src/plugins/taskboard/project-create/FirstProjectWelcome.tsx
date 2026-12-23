// 参加を受け入れたときのダイアログ（base のスロット participant-welcome-extras）に足す「matomezu へようこそ」の所: プロジェクトが 1 つも無い（閉じた物も数え、試験用プロジェクトは数えない）間だけ出す、
// 最初のプロジェクトを作るウェルカムステッパー。ウェルカムステッパーの段は、作成（useProjectCreate の入力と［作る］）・スロット first-project-steps に置いた段（並びの順）・完了。上に段の並びを出す。
// 段を決めたら次の段へ進み、戻らない（作ったプロジェクトは戻せない）。作ったあとは、同じダイアログの間はステッパーを出し続ける。
// 次の段では、前の段で済んだ事の 1 文を出し、完了の段では済んだ事を全部並べる。完了の段の前は、ダイアログの主ボタンを受け持つ。プロジェクトを作れない窓には出さない
import { type ReactNode, useEffect, useState } from "react"
import type { MessageKey } from "../../../plugin-api"
import {
  PROBE_ARG,
  useAllowedOn,
  useCommand,
  useMessages,
  useRecords,
  useSlotWidgetIds,
  useUiCatalog,
} from "../../../plugin-api/ui"
import { ActionButton, EmojiText, useStartTourValue } from "../../base/ui"
import { kit } from "../kit"
import { isTrialProject, PROJECT } from "../project"
import { PROJECT_ADD } from "../project/actions"
import { TUTORIAL } from "../tutorial"
import { FIRST_PROJECT_STEPS, type FirstProjectStepProps } from "."
import styles from "./ProjectCreate.module.css"
import { StepperBar } from "./StepperBar"
import { type MadeProject, useProjectCreate } from "./useProjectCreate"

// 段の並びの、作成と完了の段の id（スロットに置いたウィジェットの id と重ならない）
const MAKE_STEP = "make"
const DONE_STEP = "done"

export function FirstProjectWelcome({
  participant,
  takePrimary,
}: {
  participant: string
  takePrimary: () => () => void
}) {
  const t = useMessages(kit)
  const projects = useRecords(PROJECT.id, { where: [] })
  const making = useAllowedOn(PROJECT_ADD.id, { name: PROBE_ARG })
  const { widgets } = useUiCatalog()
  const steps = useSlotWidgetIds(FIRST_PROJECT_STEPS)
  const [made, setMade] = useState<MadeProject | null>(null)
  // 済んだ段の 1 文（作成の段から順に）。数が今の段の番号（0 は作成、steps の数より大きければ完了）
  const [done, setDone] = useState<readonly string[]>([])
  const create = useProjectCreate(m => {
    setMade(m)
    setDone([
      m.onBoard
        ? t("Made the project {name}. It is on the task board.", { name: m.name })
        : t("Made the project {name}.", { name: m.name }),
    ])
  })
  const shown = !(!making.ok && making.hidden) && (made !== null || projects.every(isTrialProject))
  const at = done.length
  // 完了の段から、使い方のツアーの一覧を開く（ようこそのダイアログは一覧に替わって閉じる）
  const usageTours = useCommand("@matomezu/base:usage-tours-open")
  // 完了の段から、チュートリアルを始める（ようこそのダイアログは閉じる）
  const startTour = useStartTourValue()
  const closeDialog = useCommand("@matomezu/base:dialog-close")
  const finished = at > steps.length
  // 完了の段の前は、ダイアログの主ボタンを受け持つ（段の決めるボタンを主ボタンにし、［閉じる］はふつうのボタン）
  useEffect(() => (shown && !finished ? takePrimary() : undefined), [shown, finished, takePrimary])
  if (!shown) return null
  const bar = [
    { id: MAKE_STEP, title: t("Step: Make") },
    ...steps.map(id => {
      // ウィジェットの title は、置いたプラグインの文言のキー
      const title = widgets.get(id)?.title
      return { id, title: title === undefined ? "" : t(title as MessageKey) }
    }),
    { id: DONE_STEP, title: t("Step: Done") },
  ]
  // ウェルカムステッパーの段は 1 つずつ描く（Slot は置いた物を全部描くので、置いた物の定義を読んで今の 1 つだけ描く）。ビューの props はスロットの物
  const stepId = made !== null && !finished && at > 0 ? steps[at - 1] : undefined
  const Step = stepId === undefined ? undefined : (widgets.get(stepId)?.view as (p: FirstProjectStepProps) => ReactNode)
  // 段 index の next: 押し重ねても 1 度だけ進む
  const nextOf = (index: number) => (text: string) => setDone(d => (d.length === index ? [...d, text] : d))
  return (
    <section className={styles.welcome}>
      <p className={styles.welcomeTitle}>{t("Welcome to matomezu")}</p>
      <StepperBar steps={bar} at={at} />
      {made === null ? (
        <>
          <p className={styles.welcomeText}>{t("Make the first project to manage your tasks")}</p>
          {create.view}
          <div className={styles.welcomeButtons}>
            <ActionButton form={create.form} primary disabled={!create.ready}>
              {t("Make")}
            </ActionButton>
          </div>
        </>
      ) : finished ? (
        <>
          <p className={styles.welcomeDone}>{t("All set!")}</p>
          <ul className={styles.welcomeSummary}>
            {done.map((text, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 済んだ段は足すだけで並びが変わらない
              <li key={i}>
                <EmojiText text={text} />
              </li>
            ))}
          </ul>
          <div className={styles.welcomeButtons}>
            {usageTours.shown && <ActionButton onClick={() => usageTours.run()}>{t("Usage tours…")}</ActionButton>}
            <ActionButton
              onClick={() => {
                closeDialog.run()
                startTour(TUTORIAL.id)
              }}
            >
              {t("Start the tutorial")}
            </ActionButton>
          </div>
        </>
      ) : (
        <>
          <p className={styles.welcomeDoneLine}>
            <EmojiText text={done[at - 1] ?? ""} />
          </p>
          {Step && stepId && <Step key={stepId} project={made.project} participant={participant} next={nextOf(at)} />}
        </>
      )}
    </section>
  )
}
