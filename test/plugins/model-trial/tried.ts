// 組んだ機能台帳のワークフローの定義に、レコード record を答えさせるテストの手伝い
import { workflowIn } from "../../../web/src/plugins/model-trial/workflow-part"
import { CORE_CATALOG } from "../../support"

export function triedIn(record: unknown) {
  const read = workflowIn(CORE_CATALOG, record)
  if (!read) throw new Error("ワークフローの定義が答えない")
  const { settings: _, ...tried } = read
  return tried
}

export const carriedIn = (record: unknown) => workflowIn(CORE_CATALOG, record)?.settings
