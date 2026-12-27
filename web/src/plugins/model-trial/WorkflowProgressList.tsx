// ワークフローの試験の進み: 試験中に、試験会場の結果の表の所へ出す、試す場面と合格の条件の一覧。進み中の場面には、その場面に入ってからの秒数を出す
import { useMessages, useRecordedCalls } from "../../plugin-api/ui"
import { EmojiText } from "../base/ui"
import { ConditionText } from "./ConditionText"
import { useWorkflowName } from "./hooks"
import { kit } from "./kit"
import { MarkSign, SceneProgressSign } from "./MarkSign"
import { Seconds } from "./TrialProgressList"
import styles from "./TrialVenue.module.css"
import type { Trial } from "./trial"
import { SCENE_WORDS } from "./words"
import { conditionProgressOf, sceneProgressOf, sceneSinceOf, TRIED_SCENES } from "./workflow-part"

export function WorkflowProgressList({ trial, tried }: { trial: Trial; tried: NonNullable<Trial["workflow"]> }) {
  const t = useMessages(kit)
  const calls = useRecordedCalls(trial.id)
  // 届いた試験のプロジェクトは、頼んだホストの物
  const name = useWorkflowName(trial.origin?.kind === "arrived" ? undefined : tried.project)
  const marks = sceneProgressOf(tried, calls)
  const since = sceneSinceOf(tried, calls, trial.startedAt)
  const nudged = tried.steps.nudges.some(n => Date.parse(n.at) >= Date.parse(since))
  return (
    <>
      <p className={styles.heading}>
        <b>{t("Progress of the trial")}</b>
        <span>
          <EmojiText text={name} />
        </span>
      </p>
      <div className={styles.progress}>
        <ul className={styles.items} aria-label={t("Progress of the trial")}>
          {TRIED_SCENES.map(scene => {
            const mark = marks[scene]
            const working = mark === "working"
            return (
              <li key={scene} data-mark={mark} {...(working ? { "aria-current": "step" as const } : {})}>
                <SceneProgressSign mark={mark} />
                <span>{t(SCENE_WORDS[scene].short)}</span>
                <small>{t(tried.scenes.includes(scene) ? SCENE_WORDS[scene].long : "Off, so not tried")}</small>
                {working && (
                  <span className={styles.points}>
                    <Seconds since={since} />
                  </span>
                )}
                {working && nudged && <p className={styles.stumble}>{t("It was nudged. Waiting for the answer")}</p>}
              </li>
            )
          })}
        </ul>
        {tried.conditions.length > 0 && (
          <>
            <p className={styles.verdict}>{t("Conditions to pass")}</p>
            <ul className={styles.items} aria-label={t("Conditions to pass")}>
              {tried.conditions.map((c, i) => {
                const mark = conditionProgressOf(tried.steps, c)
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 試験中の条件は並びが変わらず、同じ条件が 2 つあることもある
                  <li key={i} data-mark={mark}>
                    <MarkSign mark={mark} />
                    <ConditionText condition={c} />
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </div>
    </>
  )
}
