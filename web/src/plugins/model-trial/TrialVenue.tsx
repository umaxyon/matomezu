// 試験会場のダイアログ: 上に選んでいる AI の鳥・名前・モデルと試験の趣旨、真ん中にこれまでの結果の表（試験中は、試験の進み）、一番下に開始の確認（試験中は、［試験をやめる］）。
// 試験は、このダイアログを閉じても、始めた窓が続ける。点が付いて終わったら、その AI の行を開く（ワークフローの試験なら、点と結果の枠を出す）
import { useEffect, useRef, useState } from "react"
import { type DialogProps, useMessages, useRecords } from "../../plugin-api/ui"
import { Dialog, useWorkroomRows } from "../base/ui"
import { kit } from "./kit"
import { NONE_OPEN, ResultTable } from "./ResultTable"
import { ARRIVED } from "./request"
import { RESULT, WORKFLOW_RESULT } from "./results"
import { TrialAllowsRow } from "./TrialAllows"
import { ChosenAi, Footer, RunningFooter, StartFooter, UnscoredTrials } from "./TrialParts"
import { TrialProgressList } from "./TrialProgressList"
import styles from "./TrialVenue.module.css"
import { TRIAL } from "./trial"
import { candidatesOf, chosenOf, isResultOfTrial, NOBODY, resultRowsOf, resultWithRunOf } from "./venue"
import { WorkflowEnded } from "./WorkflowEnded"
import { WorkflowProgressList } from "./WorkflowProgressList"
import { type EndedWorkflow, endedWorkflowOf } from "./workflow-rows"

export function TrialVenueDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  const candidates = candidatesOf(useWorkroomRows())
  const trials = useRecords(TRIAL.id, { where: [] })
  const results = useRecords(RESULT.id, { where: [] })
  const workflowResults = useRecords(WORKFLOW_RESULT.id, { where: [] })
  const arrived = useRecords(ARRIVED.id, { where: [] })
  const [workflowEnded, setWorkflowEnded] = useState<EndedWorkflow>()
  const [picked, setPicked] = useState<string>()
  const [open, setOpen] = useState<string | typeof NONE_OPEN>(NONE_OPEN)
  const chosen = chosenOf(candidates, trials, picked)
  const trial = chosen === NOBODY ? undefined : trials.find(x => x.participant === chosen.participant)
  // 見ている間に試験が終わったら、その AI を選んだまま（ほかの AI の試験中でも）、点が付いていればその結果の行を開く
  const seen = useRef(trial)
  useEffect(() => {
    if (trial) {
      seen.current = trial
      setPicked(trial.participant)
      setWorkflowEnded(undefined)
      return
    }
    const ended = seen.current
    if (ended === undefined || trials.some(x => x.id === ended.id)) return
    seen.current = undefined
    if (ended.workflow) {
      setWorkflowEnded(endedWorkflowOf(ended, workflowResults, arrived))
      return
    }
    const result = resultWithRunOf(results, ended, isResultOfTrial)
    if (result) setOpen(result.id)
  }, [trial, trials, results, workflowResults, arrived])
  const rows = resultRowsOf(results, candidates, chosen)
  return (
    <Dialog title={t("Trial venue")} width={720} onClose={onClose}>
      {chosen !== NOBODY && (
        <ChosenAi chosen={chosen} candidates={candidates} fixed={trial !== undefined} onPick={setPicked} />
      )}
      <p className={styles.about}>
        {t(
          trial?.workflow
            ? "The text of a project is copied to a project for the trial, and the AI is given one small task there. It is asked not to touch files."
            : "Find out, before you start, whether matomezu works with this AI. It tries 6 operations of matomezu and one small task, and gives a score out of 100.",
        )}
      </p>
      {trial?.workflow ? (
        <WorkflowProgressList trial={trial} tried={trial.workflow} />
      ) : trial ? (
        <TrialProgressList trial={trial} />
      ) : (
        <>
          {workflowEnded && <WorkflowEnded ended={workflowEnded} />}
          <p className={styles.heading}>
            <b>{t("Results so far")}</b>
            <span>{t("Every model tried on this matomezu, with its latest scored run")}</span>
          </p>
          {rows.length === 0 ? (
            <p className={styles.nothing}>{t("No model has been tried yet")}</p>
          ) : (
            <>
              <ResultTable rows={rows} open={open} onOpen={setOpen} />
              <p className={styles.hint}>{t("Press a row to see why it was refused, and its other runs")}</p>
            </>
          )}
        </>
      )}
      <TrialAllowsRow />
      <UnscoredTrials project={undefined} />
      {chosen === NOBODY ? (
        <Footer
          title={t("No AI is in a workroom")}
          text={t("Have an AI join a workroom, then come back here.")}
          onClose={onClose}
        />
      ) : trial ? (
        <RunningFooter key={trial.id} trial={trial} listed onClose={onClose} />
      ) : (
        <StartFooter
          key={chosen.participant}
          chosen={chosen}
          text={t(
            "It takes about 1 to 3 minutes, longer if the AI gets stuck, and uses the usage limit of this AI. The screen answers questions and gives the OK in your place. When it ends, this AI is asked to clear its conversation. Keep this window open.",
          )}
          onClose={onClose}
        />
      )}
    </Dialog>
  )
}
