// 試験会場を見ている間に、点が付いて終わったワークフローの試験の枠: 点と、その場で開く結果。届いた試験の結果は頼んだホストに返すので、終わったことだけを出す
import { useState } from "react"
import { useMessages, useRecords } from "../../plugin-api/ui"
import { ActionButton, EmojiText } from "../base/ui"
import { useWorkflowName } from "./hooks"
import { kit } from "./kit"
import { WORKFLOW_RESULT, type WorkflowResult } from "./results"
import styles from "./TrialVenue.module.css"
import type { WorkflowRun } from "./trial"
import { RunDetail } from "./WorkflowResults"
import { workflowScoreOf } from "./workflow-part"
import type { EndedWorkflow } from "./workflow-rows"

export function WorkflowEnded({ ended }: { ended: EndedWorkflow }) {
  const t = useMessages(kit)
  const results = useRecords(WORKFLOW_RESULT.id, { where: [] })
  if (ended.kind === "returned")
    return (
      <div role="status" className={styles.ended}>
        <div className={styles.asking}>
          <b>{t("The workflow trial ended")}</b>
          <span>{t("The result goes back to the host that asked for it")}</span>
        </div>
      </div>
    )
  const result = results.find(r => r.id === ended.result)
  const run = result?.runs.find(r => r.startedAt === ended.startedAt)
  return result && run ? <Kept result={result} run={run} /> : null
}

function Kept({ result, run }: { result: WorkflowResult; run: WorkflowRun }) {
  const t = useMessages(kit)
  const name = useWorkflowName(result.project)
  const [open, setOpen] = useState(false)
  return (
    <div className={styles.ended}>
      <div role="status" className={styles.asking}>
        <b>{t("The workflow trial ended: {score} points", { score: workflowScoreOf(run) })}</b>
        <span>
          <EmojiText text={name} />
        </span>
      </div>
      <ActionButton aria-expanded={open} onClick={() => setOpen(!open)}>
        {t(open ? "Close the result" : "See the result")}
      </ActionButton>
      {open && (
        <div className={styles.endedDetail}>
          <RunDetail run={run} />
        </div>
      )}
    </div>
  )
}
