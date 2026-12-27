// ワークフローの設定と、プロンプトを書き分けられるモデルを読むフック
import { NO_RECORD } from "../../plugin-api"
import { useRecord } from "../../plugin-api/ui"
import { aiProgramOf, NO_MODEL, NO_OCCUPANT } from "../base"
import { useWorkroomRows } from "../base/ui"
import { MODELS } from "./models"
import { empty, sameTarget, type Target, WORKFLOW } from "./settings"

export function useWorkflow(id: string) {
  const record = useRecord(WORKFLOW.id, id)
  return record === NO_RECORD ? empty(id) : record
}
export function useModels() {
  const stored = useRecord(MODELS.id, "models")
  const models: Target[] = stored === NO_RECORD ? [] : [...stored.models]
  const rows = useWorkroomRows()
  for (const { participant, model } of rows) {
    if (participant === NO_OCCUPANT || model === NO_MODEL) continue
    const target = { program: aiProgramOf(participant.ai), model }
    if (!models.some(m => sameTarget(m, target))) models.push(target)
  }
  return models
}
