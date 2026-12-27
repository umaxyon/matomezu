// 試験会場とワークフローの試験のダイアログが、どちらも使う部品: 選んでいる AI の帯と、点が付かずに終わった訳と、一番下の段（開始の確認・試験中）
import { type ReactNode, useState } from "react"
import { NO_RECORD, NO_STATE } from "../../plugin-api"
import { useMessages, usePluginState, useRecord, useRecords } from "../../plugin-api/ui"
import { modelText } from "../base"
import { ActionButton, BirdWalk, controlClass, EmojiText, Problem, useRefusalText } from "../base/ui"
import { useStartTrial, useWorkflowName } from "./hooks"
import { TRIAL_ITEMS } from "./items"
import { kit } from "./kit"
import { ARRIVED, REQUEST } from "./request"
import { RUNNING, type Unscored } from "./running"
import { useEndTrial } from "./TrialRunner"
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
function Footer({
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

// 参加している AI が居ないときの、一番下の段
export function NobodyFooter({ onClose }: { onClose: () => void }) {
  const t = useMessages(kit)
  return (
    <Footer
      title={t("No AI is in a workroom")}
      text={t("Have an AI join a workroom, then come back here.")}
      onClose={onClose}
    />
  )
}

// この窓が進めて、点が付かずに終わった試験の訳（次に試験を始めるまで出す）。project はワークフローの試験のダイアログのプロジェクト（試験会場なら undefined で、全部の訳を出す）
export function UnscoredTrials({ project }: { project: string | undefined }) {
  const running = usePluginState(kit, RUNNING)
  const trials = useRecords(TRIAL.id, { where: [] })
  if (running === NO_STATE) return null
  // 常駐が片付けを断って試験が続いていれば、まだ終わっていない
  return running.unscored
    .filter(u => (project === undefined || u.project === project) && !trials.some(x => x.id === u.trial))
    .map(u => <UnscoredTrial key={u.trial} unscored={u} named={project === undefined && u.project !== undefined} />)
}

// 訳 1 つ。named なら、どのプロジェクトのワークフローかを添える
function UnscoredTrial({ unscored, named }: { unscored: Unscored; named: boolean }) {
  const t = useMessages(kit)
  const { name } = unscored
  const workflow = useWorkflowName(unscored.project)
  return (
    <p role="alert" className={styles.unscored}>
      <b>
        <EmojiText
          text={
            named
              ? t("{name}: ended without a score ({workflow})", { name, workflow })
              : t("{name}: ended without a score", { name })
          }
        />
      </b>
      {t(INTERRUPTION_WORDS[unscored.interrupted])}
    </p>
  )
}

// 開始の確認。text は掛かる時間などの説明、workflow はワークフローの試験で試す物、missing は始める前に足りない物（あれば押せない）
export function StartFooter({
  chosen,
  text,
  workflow,
  missing = "",
  onClose,
}: {
  chosen: Candidate
  text: string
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
    const done = start(chosen, workflow ? { workflow } : {})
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

// 頼みから始まった試験の、頼んだ AI。届いた試験でもホストの名前は出さない（どのホストかは、試験の許しのダイアログで見る）
function AskedBy({ origin }: { origin: NonNullable<Trial["origin"]> }) {
  const t = useMessages(kit)
  const request = useRecord(REQUEST.id, origin.kind === "request" ? origin.id : "")
  const arrived = useRecord(ARRIVED.id, origin.kind === "arrived" ? origin.id : "")
  if (arrived !== NO_RECORD) {
    return (
      <p className={styles.askedBy}>
        <EmojiText
          text={t("{name} on a paired host asked for it, and the user there started it", { name: arrived.asker })}
        />
      </p>
    )
  }
  return request === NO_RECORD ? null : (
    <p className={styles.askedBy}>
      <EmojiText text={t("{name} asked for it, and you started it", { name: request.asker })} />
    </p>
  )
}

// 試験中の段: 進みと［試験をやめる］。listed は、同じダイアログが試験の進みの一覧を出しているか（出していれば、今の項目は書かない）
export function RunningFooter({
  trial,
  listed = false,
  onClose,
}: {
  trial: Trial
  listed?: boolean
  onClose: () => void
}) {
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
      {trial.origin && <AskedBy origin={trial.origin} />}
      <Footer
        title={
          trial.workflow
            ? t(trial.workflow.steps.asked ? "Workflow trial: at work after your answer" : "Workflow trial: at work")
            : listed
              ? t("On trial")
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
