// 試験会場とワークフローの試験のダイアログが、どちらも使う部品: 選んでいる AI の帯と、点が付かずに終わった訳と、一番下の段（開始の確認・試験中）
import { type ReactNode, useState } from "react"
import { NO_STATE } from "../../plugin-api"
import { useMessages, usePluginState, useRecords } from "../../plugin-api/ui"
import { modelText, NO_EFFORT } from "../base"
import { ActionButton, BirdWalk, controlClass, EmojiText, Problem, useRefusalText } from "../base/ui"
import { TRIAL_ITEMS } from "./items"
import { kit } from "./kit"
import { RUNNING } from "./running"
import { useEndTrial, useStartTrial } from "./TrialRunner"
import styles from "./TrialVenue.module.css"
import { TRIAL, type Trial } from "./trial"
import { type Candidate, readinessOf } from "./venue"
import { INTERRUPTION_WORDS, ITEM_WORDS } from "./words"
import type { TriedWorkflow } from "./workflow-part"

// 選んでいる AI の鳥・名前・モデル。ほかにも参加していれば選び替えられる（試験中は fixed で替えない）
export function ChosenAi({
  chosen,
  candidates,
  fixed,
  onPick,
}: {
  chosen: Candidate
  candidates: readonly Candidate[]
  fixed: boolean
  onPick: (participant: string) => void
}) {
  const t = useMessages(kit)
  return (
    <div className={styles.sky}>
      <BirdWalk
        key={chosen.room.id}
        bird={chosen.room.bird}
        {...(chosen.room.palette ? { palette: chosen.room.palette } : {})}
        arrival="fly"
        awayLabel={chosen.room.name}
      >
        {style => <span className={styles.bird} style={style} aria-hidden />}
      </BirdWalk>
      <div className={styles.who}>
        {candidates.length > 1 && !fixed ? (
          <select
            className={controlClass}
            aria-label={t("The AI to try")}
            value={chosen.participant}
            onChange={e => onPick(e.target.value)}
          >
            {candidates.map(c => (
              <option key={c.participant} value={c.participant}>
                {c.room.name}
              </option>
            ))}
          </select>
        ) : (
          <b>
            <EmojiText text={chosen.room.name} />
          </b>
        )}
        <span>{modelText(chosen.model, chosen.effort)}</span>
      </div>
    </div>
  )
}

// 一番下の段: 見出しと説明、右に［閉じる］（onClose があれば）と、もう 1 つのボタン
export function Footer({
  title,
  text,
  onClose,
  children,
}: {
  title: string
  text: string
  onClose?: () => void
  children?: ReactNode
}) {
  const t = useMessages(kit)
  return (
    <div className={styles.footer}>
      <div className={styles.asking}>
        <b>{title}</b>
        <span>{text}</span>
      </div>
      {onClose && <ActionButton onClick={onClose}>{t("Close")}</ActionButton>}
      {children}
    </div>
  )
}

// この窓が進めて、点が付かずに終わった試験の訳（次に試験を始めるまで出す）。project はワークフローの試験のダイアログのプロジェクト（試験会場なら undefined）
export function UnscoredTrials({ project }: { project: string | undefined }) {
  const t = useMessages(kit)
  const running = usePluginState(kit, RUNNING)
  const trials = useRecords(TRIAL.id, { where: [] })
  if (running === NO_STATE) return null
  // 常駐が片付けを断って試験が続いていれば、まだ終わっていない
  return running.unscored
    .filter(u => u.project === project && !trials.some(x => x.id === u.trial))
    .map(u => (
      <p key={u.trial} role="alert" className={styles.unscored}>
        <b>
          <EmojiText text={t("{name}: ended without a score", { name: u.name })} />
        </b>
        {t(INTERRUPTION_WORDS[u.interrupted])}
      </p>
    ))
}

// 開始の確認。text は掛かる時間などの説明、workflow はワークフローの試験で試す物、missing は始める前に足りない物（あれば押せない）
export function StartFooter({
  chosen,
  text,
  projectName,
  ticketName,
  workflow,
  missing = "",
  onClose,
}: {
  chosen: Candidate
  text: string
  projectName: string
  ticketName: string
  workflow?: TriedWorkflow
  missing?: string
  onClose: () => void
}) {
  const t = useMessages(kit)
  const start = useStartTrial()
  const refusalText = useRefusalText()
  const [problem, setProblem] = useState("")
  const readiness = readinessOf(chosen)
  if (readiness !== "ready")
    return (
      <Footer
        title={t("The trial cannot start now")}
        text={
          readiness === "working"
            ? t("This AI has work in progress. Start the trial when it has none.")
            : t("This AI still has work to hand over. Start the trial after that.")
        }
        onClose={onClose}
      />
    )
  const begin = () => {
    const done = start({
      workroom: chosen.room.id,
      start: {
        participant: chosen.participant,
        model: chosen.model,
        ...(chosen.effort === NO_EFFORT ? {} : { effort: chosen.effort }),
        ...(workflow ? { workflow } : {}),
      },
      projectName,
      ticketName,
    })
    if (!done.ok) {
      const refused = refusalText(done)
      setProblem(typeof refused === "string" ? refused : t("The trial could not start"))
    }
  }
  return (
    <>
      {problem !== "" && <Problem>{problem}</Problem>}
      <Footer title={t("Start the trial?")} text={missing || text}>
        <ActionButton primary disabled={missing !== ""} onClick={begin}>
          {t("Start")}
        </ActionButton>
      </Footer>
    </>
  )
}

// 試験中の段: 進みと［試験をやめる］
export function RunningFooter({ trial, onClose }: { trial: Trial; onClose: () => void }) {
  const t = useMessages(kit)
  const { finish } = useEndTrial(trial)
  // やめたのにこの段がまだ在れば、片付けが断られている
  const [failed, setFailed] = useState(false)
  const stop = () => {
    finish("stopped")
    setFailed(true)
  }
  const asked = TRIAL_ITEMS.filter(item => trial.progress[item] !== undefined)
  const now = asked.at(-1) ?? TRIAL_ITEMS[0]
  return (
    <>
      {failed && <Problem>{t("The trial could not stop. Try again in a moment.")}</Problem>}
      <Footer
        title={
          trial.workflow
            ? t(trial.workflow.steps.asked ? "Workflow trial: at work after your answer" : "Workflow trial: at work")
            : t("On trial ({at} / {all}): {item}", {
                at: Math.max(asked.length, 1),
                all: TRIAL_ITEMS.length,
                item: t(ITEM_WORDS[now].long),
              })
        }
        text={t("You can close this dialog and the trial goes on. Keep the window open.")}
        onClose={onClose}
      >
        <ActionButton danger onClick={stop}>
          {t("Stop the trial")}
        </ActionButton>
      </Footer>
    </>
  )
}
