// 試験を始める所（試験会場・試験の頼みの郵便・届いた試験）と、進めるウィジェットが使うフック
import { useEffect, useRef } from "react"
import { NO_RECORD, NO_STATE } from "../../plugin-api"
import { useActions, useCoreCatalog, useMessages, useRecord, useUpdatePluginState } from "../../plugin-api/ui"
import { NO_EFFORT } from "../base"
import { kit } from "./kit"
import { RUNNING } from "./running"
import { prepareSteps } from "./steps"
import { PROJECT, type Trial } from "./trial"
import type { Candidate } from "./venue"
import { type TriedWorkflow, WORKFLOW, workflowIn } from "./workflow-part"

const CHECK_MS = 1000 // 様子を見直す間隔

// プロジェクト project のワークフローの、試す場面と文を見分ける値（答える定義が無ければ、試す場面は無い）
export function useTriedIn(project: string): Pick<TriedWorkflow, "text" | "scenes"> {
  const read = workflowIn(useCoreCatalog(), useRecord(WORKFLOW, project))
  return { scenes: read?.scenes ?? [], text: read?.text ?? "" }
}

// プロジェクト project のワークフローの呼び方（ほかのホストの物か消えていて、名前が分からなければ、ワークフローの試験とだけ呼ぶ）
export function useWorkflowName(project: string | undefined): string {
  const t = useMessages(kit)
  const record = useRecord(PROJECT, project ?? "")
  return record === NO_RECORD ? t("Workflow trial") : t("Workflow of the project {name}", { name: record.name })
}

// 試験を始める: 用意をまとめて行い、この窓が進める試験にする（断られたら、何も作らない）。
// workflow はワークフローの試験で試す物、settings は届いたその設定、origin は試験の頼みか届いた試験
export function useStartTrial(): (
  chosen: Candidate,
  given?: { workflow?: TriedWorkflow; settings?: Readonly<Record<string, unknown>>; origin?: Trial["origin"] },
) => ReturnType<ReturnType<typeof useActions>["runBulk"]> {
  const t = useMessages(kit)
  const { runBulk } = useActions()
  const updateRunning = useUpdatePluginState(kit, RUNNING)
  return (chosen, { workflow, settings, origin } = {}) => {
    const done = runBulk(
      prepareSteps({
        workroom: chosen.room.id,
        start: {
          participant: chosen.participant,
          model: chosen.model,
          ...(chosen.effort === NO_EFFORT ? {} : { effort: chosen.effort }),
          ...(workflow ? { workflow } : {}),
          ...(origin ? { origin } : {}),
        },
        ...(settings ? { settings } : {}),
        projectName: t(workflow ? "Workflow trial" : "Model trial"),
        ticketName: t(workflow ? "Write a notice (workflow trial)" : "Add up the numbers (model trial)"),
      }),
    )
    const started = done.ok ? (done.results.at(-1) as { trial?: string } | undefined)?.trial : undefined
    if (started !== undefined)
      updateRunning(now => ({ trials: [...(now === NO_STATE ? [] : now.trials), started], unscored: [] }))
    return done
  }
}

// 決まった間隔で、最後に描いたときの check を行う
export function useEverySecond(check: () => void) {
  const last = useRef(check)
  useEffect(() => {
    last.current = check
  })
  useEffect(() => {
    const timer = setInterval(() => last.current(), CHECK_MS)
    return () => clearInterval(timer)
  }, [])
}
