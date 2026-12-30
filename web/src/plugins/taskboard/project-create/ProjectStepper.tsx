// プロジェクト作成ステッパー: 作成（useProjectCreate の入力と［作る］）・スロット steps に置いた段（並びの順）・完了を、1 つずつ順に出す枠。上に段の並びを出す。
// 段を決めたら次の段へ進み、戻らない（作ったプロジェクトは戻せない）。完了の段では、済んだ事を全部並べる。
// 参加を受け入れたときのダイアログ（FirstProjectWelcome）と、プロジェクトを作るダイアログ（ProjectCreateDialog）が使い、ボタンと閉じ方の違いは使う側が渡す
import { type ReactNode, useRef, useState } from "react"
import type { MessageKey } from "../../../plugin-api"
import { useMessages, useSlotWidgetIds, useUiCatalog } from "../../../plugin-api/ui"
import { ActionButton, DialogStep, EmojiText } from "../../base/ui"
import { kit } from "../kit"
import type { FIRST_PROJECT_STEPS, NEW_PROJECT_STEPS, ProjectStepProps } from "."
import styles from "./ProjectCreate.module.css"
import { StepperBar } from "./StepperBar"
import { type ProjectCreate, useProjectCreate } from "./useProjectCreate"

// 段の並びの、作成と完了の段の id（スロットに置いたウィジェットの id と重ならない）
const MAKE_STEP = "make"
const DONE_STEP = "done"

// 今の所: 作成（入力中・作るのを頼んで答えを待つ間）・スロットの段・完了
export type ProjectStepperAt = "make" | "making" | "steps" | "done"

export function ProjectStepper<P extends object>({
  steps: slot,
  stepProps,
  make,
  doneButtons,
  onAt,
}: {
  steps: typeof FIRST_PROJECT_STEPS | typeof NEW_PROJECT_STEPS
  stepProps: P // 段に、作ったプロジェクトの id と next のほかに渡す物
  // 作成の段の見出し title（無くてもよい）と、［作る］の左に置くボタン・閉じさせないか（どちらも入力の今の様子で決める）
  make: { title?: string; buttons: (create: ProjectCreate) => ReactNode; hold: (create: ProjectCreate) => boolean }
  doneButtons: ReactNode
  onAt?: (at: ProjectStepperAt) => void // 今の所が変わったら呼ぶ
}) {
  const t = useMessages(kit)
  const { widgets } = useUiCatalog()
  const steps = useSlotWidgetIds(slot)
  const [project, setProject] = useState<string | null>(null)
  // 済んだ段の 1 文（作成の段から順に）。数が今の段の番号（0 は作成、steps の数より大きければ完了）
  const [done, setDone] = useState<readonly string[]>([])
  const current = useRef(0) // 今の段の番号（描き直しを待たずに見る）
  // 段 index で、済んだ事 text を足して次へ進む。もう先へ進んだ段から遅れて呼ばれても、何もしない
  const goOn = (index: number, text: string) => {
    if (current.current !== index) return
    current.current = index + 1
    setDone(d => [...d, text])
    onAt?.(index + 1 > steps.length ? "done" : "steps")
  }
  const create = useProjectCreate(
    m => {
      setProject(m.project)
      goOn(
        0,
        m.onBoard
          ? t("Made the project {name}. It is on the task board.", { name: m.name })
          : t("Made the project {name}.", { name: m.name }),
      )
    },
    making => onAt?.(making ? "making" : "make"),
  )
  const at = done.length
  const finished = at > steps.length
  const bar = [
    { id: MAKE_STEP, title: t("Step: Make") },
    ...steps.map(id => {
      // ウィジェットの title は、置いたプラグインの文言のキー
      const title = widgets.get(id)?.title
      return { id, title: title === undefined ? "" : t(title as MessageKey) }
    }),
    { id: DONE_STEP, title: t("Step: Done") },
  ]
  // 段は 1 つずつ描く（Slot は置いた物を全部描くので、置いた物の定義を読んで今の 1 つだけ描く）。ビューの props はスロットの物
  const stepId = project !== null && !finished ? steps[at - 1] : undefined
  const Step = stepId === undefined ? undefined : (widgets.get(stepId)?.view as (p: ProjectStepProps & P) => ReactNode)
  return (
    <section className={styles.frame}>
      <StepperBar steps={bar} at={at} />
      {project === null ? (
        <DialogStep
          {...(make.title === undefined ? {} : { title: make.title })}
          hold={make.hold(create)}
          buttons={
            <>
              {make.buttons(create)}
              <ActionButton form={create.form} primary disabled={!create.ready}>
                {t("Make")}
              </ActionButton>
            </>
          }
        >
          {create.view}
        </DialogStep>
      ) : finished ? (
        <DialogStep title={t("All set!")} center hold={false} buttons={doneButtons}>
          <ul className={styles.summary}>
            {done.map((text, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 済んだ段は足すだけで並びが変わらない
              <li key={i}>
                <EmojiText text={text} />
              </li>
            ))}
          </ul>
        </DialogStep>
      ) : (
        Step && <Step key={stepId} {...stepProps} project={project} next={text => goOn(at, text)} />
      )}
    </section>
  )
}
