// 参加した AI のフックか MCP が知らせたモデルを、プログラムと組にして残す。プログラムの版が変わっても同じタブを使う。
// AI が名乗っただけのモデルは残さない（参加中は画面が候補に足す。use-workflow.tsx の useModels）。
import { z } from "zod"
import { type FollowStepDef, REMOVED } from "../../plugin-api"
import { aiProgramOf } from "../base"
import { INSTRUCTIONS } from "./instructions"
import { kit } from "./kit"
import { sameTarget, type Target } from "./settings"
export const MODELS = kit.defineSubject({
  id: "models",
  title: "Models",
  aiDescription: "Models that the hooks or MCP clients of AIs that joined this host reported.",
  version: 2,
  // 版 1 は名乗っただけのモデルも残し、知らされた物と見分けられないので、空にする
  migrate: { 1: () => ({ id: "models", models: [] }) },
  record: z.strictObject({
    id: z.string().min(1),
    models: z.array(z.strictObject({ program: z.string(), model: z.string() })),
  }),
  aiInstructions: INSTRUCTIONS,
})
export const REMEMBER: FollowStepDef<"@matomezu/base:participant"> = {
  watches: "@matomezu/base:participant",
  writes: [MODELS.id],
  reads: () => [{ subject: MODELS.id, id: "models" }],
  follow: ({ after }, ctx) => {
    if (after === REMOVED || after.state !== "joined" || after.reportedModel === undefined) return {}
    return { records: addedModel(ctx.record(MODELS.id, "models"), after.ai, after.reportedModel) }
  },
}
function addedModel(value: unknown, ai: string, model: string) {
  const models = MODELS.record.safeParse(value).data?.models ?? []
  const target = { program: aiProgramOf(ai), model: model.trim() }
  if (!target.model || models.some((m: Target) => sameTarget(m, target))) return []
  return [{ subject: MODELS.id, id: "models", record: { id: "models", models: [...models, target] } }]
}
