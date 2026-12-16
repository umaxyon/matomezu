// 参加したモデルをプログラムと組にして残す。プログラムの版が変わっても同じタブを使う。
import { z } from "zod"
import { type FollowStepDef, REMOVED } from "../../plugin-api"
import { kit } from "./kit"
import { sameTarget, type Target } from "./settings"

export function programOf(ai: string) {
  const name = ai.trim().split(/\s/)[0]?.toLowerCase()
  if (name === "claude-code" || name === "claude") return "Claude"
  if (name === "codex-mcp-client" || name === "codex") return "Codex"
  return name || "unknown"
}
export const MODELS = kit.defineSubject({
  id: "models",
  title: "Models",
  aiDescription: "Models of AIs that joined this host.",
  record: z.strictObject({
    id: z.string().min(1),
    models: z.array(z.strictObject({ program: z.string(), model: z.string() })),
  }),
  keys: {},
})
export const REMEMBER: FollowStepDef<"@matomezu/base:participant"> = {
  watches: "@matomezu/base:participant",
  writes: [MODELS.id],
  reads: () => [{ subject: MODELS.id, id: "models" }],
  follow: ({ after }, ctx) => {
    if (after === REMOVED || after.state !== "joined" || !after.model.trim()) return {}
    const parsed = MODELS.record.safeParse(ctx.record(MODELS.id, "models"))
    const models = parsed.success ? parsed.data.models : []
    const target = { program: programOf(after.ai), model: after.model.trim() }
    if (models.some((m: Target) => sameTarget(m, target))) return {}
    return { records: [{ subject: MODELS.id, id: "models", record: { id: "models", models: [...models, target] } }] }
  },
}
