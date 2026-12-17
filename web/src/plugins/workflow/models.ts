// 参加したモデルをプログラムと組にして残す。プログラムの版が変わっても同じタブを使う。
import { z } from "zod"
import { type FollowStepDef, REMOVED } from "../../plugin-api"
import { INSTRUCTIONS } from "./instructions"
import { kit } from "./kit"
import { programOf } from "./program"
import { sameTarget, type Target } from "./settings"
export const MODELS = kit.defineSubject({
  id: "models",
  title: "Models",
  aiDescription: "Models of AIs that joined this host.",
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
    if (after === REMOVED || after.state !== "joined") return {}
    return { records: addedModel(ctx.record(MODELS.id, "models"), after.ai, after.reportedModel ?? after.model) }
  },
}
function addedModel(value: unknown, ai: string, model: string) {
  const models = MODELS.record.safeParse(value).data?.models ?? []
  const target = { program: programOf(ai), model: model.trim() }
  if (!target.model || models.some((m: Target) => sameTarget(m, target))) return []
  return [{ subject: MODELS.id, id: "models", record: { id: "models", models: [...models, target] } }]
}
