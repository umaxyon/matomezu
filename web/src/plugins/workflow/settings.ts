// ワークフローの場面の設定。標準の初めの文と同じ物は保存せず、専用の文は同じ内容でも独立に保つ。
import { z } from "zod"
import { REMOVED } from "../../plugin-api"
import { enumRef } from "../base"
import { kit } from "./kit"

export const PROJECT = "@matomezu/taskboard:project"
export const TICKET = "@matomezu/taskboard:ticket"
export const COMMON = "common"
export const GIT = ["direct", "merge", "pr", "none"] as const
export type Git = (typeof GIT)[number]
export const TIMES = ["before", "after", "both", "never"] as const
export const PROJECT_SCENES = [
  "receive",
  "ask",
  "answer",
  "branch",
  "build",
  "review",
  "deliver",
  "mergePR",
  "complete",
  "stall",
  "refresh",
] as const
export const COMMON_SCENES = ["join", "admin", "note", "message"] as const
export const SCENE = z.enum([...PROJECT_SCENES, ...COMMON_SCENES])
export type Scene = z.infer<typeof SCENE>
export const LIMIT = 600
// 場面の文の文字数・上限・超過した文字数（上限以内なら over は 0）
export function promptLength(text: string) {
  const count = text.length
  return { count, limit: LIMIT, over: Math.max(0, count - LIMIT) }
}
// ワークフローの守り（matomezu が仕組みで守る事）と、置く場面・初めの値。画面に出すのは、効く物だけ
export const GUARDS = {
  reportChecks: { scene: "review", initial: true },
  stopUnaskedClose: { scene: "review", initial: false },
  worktreeNudge: { scene: "build", initial: true },
  mergeNudge: { scene: "deliver", initial: true },
  goOnNudge: { scene: "stall", initial: true },
  showByMail: { scene: "join", initial: true },
} as const satisfies Record<string, { scene: Scene; initial: boolean }>
export type Guard = keyof typeof GUARDS
const GUARD = z.enum(Object.keys(GUARDS) as [Guard, ...Guard[]])
export const isCommon = (scene: Scene) => COMMON_SCENES.some(s => s === scene)
const TARGET = z.strictObject({ program: z.string().min(1), model: z.string().min(1).optional() })
export type Target = z.infer<typeof TARGET>
export const PROMPT = z.strictObject({
  scene: SCENE,
  git: z.enum(GIT).optional(),
  target: TARGET.optional(),
  text: z
    .string()
    .max(LIMIT)
    .refine(s => s.trim().length > 0),
})
export type Prompt = z.infer<typeof PROMPT>
// 前の版で読めない形に変えたら、モデル試験が相手のホストへ運ぶ版（model-trial の CARRIED_VERSION）も上げる
export const PORTABLE = z.strictObject({
  git: z.enum(GIT).optional(),
  review: z.enum(TIMES).optional(),
  prOnly: z.boolean().optional(),
  off: z.array(SCENE),
  prompts: z.array(PROMPT),
  // 初めの値と違う守りだけ
  guards: z.partialRecord(GUARD, z.boolean()).optional(),
})
export const SOURCE = z.union([
  z.strictObject({ sender: z.string().min(1) }),
  z.literal("file"),
  enumRef(kit.name("settings"), z.string().min(1)),
])
export const SETTINGS = PORTABLE.extend({ id: z.string().min(1), source: SOURCE.optional() })
export type Settings = z.infer<typeof SETTINGS>
export const empty = (id: string): Settings => ({ id, off: [], prompts: [] })
export const guarded = (s: Settings, guard: Guard): boolean => s.guards?.[guard] ?? GUARDS[guard].initial
export const guardsOf = (scene: Scene): Guard[] =>
  (Object.keys(GUARDS) as Guard[]).filter(g => GUARDS[g].scene === scene)
export const sameTarget = (a?: Target, b?: Target) => a?.program === b?.program && a?.model === b?.model
export const enabled = (s: Settings, scene: Scene) =>
  scene === "review" ? s.review !== "never" : !s.off.includes(scene)
export function sceneGit(scene: Scene, s: Settings) {
  return scene === "deliver" || scene === "complete" || scene === "branch" || scene === "mergePR" ? s.git : undefined
}
// Git なしは結果を確認依頼にまとめる。保存済みの前・後・両方は他の方式のために残す。
export function reviewTime(s: Settings) {
  if (s.git === "none" && s.review !== "never") return "before"
  return s.review ?? "before"
}
export function applies(s: Settings, scene: Scene) {
  if (scene === "deliver") return s.git !== "none"
  if (scene === "branch") return s.git === "merge" || s.git === "pr"
  if (scene === "mergePR") return s.git === "pr" && !s.prOnly
  return true
}
export function promptsFor(s: Settings, scene: Scene) {
  return s.prompts.filter(p => p.scene === scene && p.git === sceneGit(scene, s))
}
export function selected(prompts: Prompt[], target?: Target) {
  const exact = prompts.find(p => sameTarget(p.target, target))
  const program = target?.model ? prompts.find(p => sameTarget(p.target, { program: target.program })) : undefined
  return exact ?? program ?? prompts.find(p => !p.target)
}
// 設定 s を Git なしにして写す物（写す先で決まる id と、写した元の印は除く）
export function withoutGit({ id: _, source: __, ...settings }: Settings): z.infer<typeof PORTABLE> {
  return { ...settings, git: "none" }
}
// 設定 s の、試験が文を見分ける値の元。式を変えると、残っている試験の結果が今の文の物と見なされなくなる
function trialSourceOf(s: Settings): string {
  const rows = s.prompts.map(p => JSON.stringify([p.scene, p.git, p.target?.program, p.target?.model, p.text])).sort()
  return JSON.stringify([[...s.off].sort(), s.review ?? "before", rows, Object.entries(s.guards ?? {}).sort()])
}
export const WORKFLOW = kit.defineSubject({
  id: "workflow",
  title: "Workflow",
  aiDescription:
    "Workflow settings for a project or all projects. In the task board, open Workflow from the bottom of the project's story map.",
  record: SETTINGS,
  refers: s => (s.id === COMMON ? [] : [{ subject: PROJECT, id: s.id }]),
  keys: { project: { type: "text", of: s => (s.id === COMMON ? undefined : s.id) } },
  boundRecords: [
    { subject: PROJECT, reads: gone => ({ where: [{ key: "project", eq: gone }] }), without: () => REMOVED },
  ],
  // モデル試験に、試す場面・文を見分ける値の元・相手のホストへ運ぶ設定（写した先で使わない、ほかの Git の選択の文は除く）を答える
  "@matomezu/model-trial:workflow-of": record => {
    const s = SETTINGS.safeParse(record).data ?? empty("unread")
    const carried = withoutGit(s)
    return {
      on: {
        receive: enabled(s, "receive"),
        ask: enabled(s, "ask"),
        answer: enabled(s, "answer"),
        review: enabled(s, "review"),
      },
      source: trialSourceOf(s),
      settings: { ...carried, prompts: carried.prompts.filter(p => p.git === undefined || p.git === "none") },
    }
  },
  // 全プロジェクト共通の守りが On なら、AI に画面を開かせず、郵便で場所を知らせさせる
  aiShowRule: {
    reads: [kit.name("workflow")],
    refusalFor: (_workroom, read) => {
      const common = SETTINGS.safeParse(read.record(kit.name("workflow"), COMMON)).data
      if (!(common ? guarded(common, "showByMail") : GUARDS.showByMail.initial)) return undefined
      return "The user's workflow keeps AIs from opening books or pages on the user's screen. To point the user at a book, a page or a record, send a mail with @matomezu/base:mail-send and its to."
    },
  },
})
export const CHANGE = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("git"), git: z.enum(GIT) }),
  z.strictObject({ kind: z.literal("guard"), guard: GUARD, on: z.boolean() }),
  z.strictObject({
    kind: z.literal("scene"),
    scene: SCENE,
    git: z.enum(GIT).optional(),
    target: TARGET.optional(),
    text: PROMPT.shape.text.nullable(),
    on: z.boolean(),
    review: z.enum(TIMES).optional(),
    prOnly: z.boolean().optional(),
  }),
])
// 保存時点の設定に選んだ場面・対象の変更だけを重ねる。他のタブや Git の選択の文を失わない。
export function changed(s: Settings, c: z.infer<typeof CHANGE>): Settings | undefined {
  if (c.kind === "git") return { ...s, git: c.git }
  if (c.kind === "guard") {
    const { [c.guard]: _, ...rest } = s.guards ?? {}
    const guards = c.on === GUARDS[c.guard].initial ? rest : { ...rest, [c.guard]: c.on }
    const { guards: __, ...plain } = s
    return Object.keys(guards).length > 0 ? { ...plain, guards } : plain
  }
  if (c.git !== sceneGit(c.scene, s) || !applies(s, c.scene)) return
  if (c.prOnly !== undefined && (c.scene !== "complete" || s.git !== "pr")) return
  const off = s.off.filter(scene => scene !== c.scene)
  if (!c.on && c.scene !== "review") off.push(c.scene)
  const prompts = s.prompts.filter(p => p.scene !== c.scene || p.git !== c.git || !sameTarget(p.target, c.target))
  if (c.text !== null) prompts.push({ scene: c.scene, git: c.git, target: c.target, text: c.text })
  return {
    ...s,
    off,
    prompts,
    ...(c.prOnly === undefined ? {} : { prOnly: c.prOnly }),
    ...(c.scene === "review" ? { review: c.review ?? "before" } : {}),
  }
}
