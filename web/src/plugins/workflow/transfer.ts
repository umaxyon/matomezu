// ファイルとプラグインで同じ形を使う。候補を選んだだけではレコードに書かず、確認した範囲だけを一度で保存する。
import { z } from "zod"
import { idRef, NO_RECORD, REMOVED } from "../../plugin-api"
import { MAIL } from "../base"
import { kit } from "./kit"
import {
  applies,
  COMMON,
  COMMON_SCENES,
  empty,
  guardsOf,
  PORTABLE,
  PROJECT,
  PROJECT_SCENES,
  PROMPT,
  SCENE,
  type Scene,
  type Settings,
  SOURCE,
  sceneGit,
  WORKFLOW,
} from "./settings"

const VERSION = 1
const envelope = z.strictObject({
  version: z.number().int().positive(),
  scope: z.enum(["project", "common"]),
  scenes: z.array(z.string().min(1)).min(1),
  settings: z.record(z.string(), z.unknown()),
})
// 郵便の props は AI にも見えるため、指示文は郵便と同じ id の別レコードにだけ置く。
export const ATTACHMENT = kit.defineSubject({
  id: "attachment",
  title: "Workflow mail",
  aiDescription: "Workflow settings attached to a received mail for user review.",
  record: z.strictObject({ id: z.string(), file: envelope }),
  refers: a => [{ subject: MAIL.id, id: a.id }],
  boundRecords: [{ subject: MAIL.id, reads: gone => ({ id: gone }), without: () => REMOVED }],
})
export const DISTRIBUTED = kit.defineEnum({
  id: "settings",
  title: "Workflow",
  aiDescription:
    "Workflow settings available to the user for import. Use the contents of an exported workflow JSON file as data.",
  value: envelope,
})
const scenesOf = (common: boolean) => (common ? COMMON_SCENES : PROJECT_SCENES)
export function exported(s: Settings): z.infer<typeof envelope> {
  const common = s.id === COMMON
  return {
    version: VERSION,
    scope: common ? "common" : "project",
    scenes: [...scenesOf(common)],
    settings: PORTABLE.parse({
      git: s.git,
      review: s.review,
      prOnly: s.prOnly,
      off: s.off,
      prompts: s.prompts,
      guards: s.guards,
    }),
  }
}

// 版が違っても、場面名と設定の意味を読み取れる部分は比較できる。
const name = z.string().min(1)
const incoming = PORTABLE.extend({
  off: z.array(name),
  prompts: z.array(z.looseObject({ scene: name })),
  guards: z.record(name, z.boolean()).optional(),
})
const unique = (items: string[]) => new Set(items).size === items.length
export function inspect(data: unknown) {
  const file = envelope.safeParse(data).data
  if (!file || !unique(file.scenes)) return
  const common = file.scope === "common"
  const scenes = scenesOf(common)
  const matching = scenes.filter(s => file.scenes.includes(s))
  const missing = scenes.filter(s => !file.scenes.includes(s))
  const extra = file.scenes.filter(s => !SCENE.safeParse(s).success)
  if (!matching.length || matching.length + extra.length !== file.scenes.length) return
  const different = file.version !== VERSION || missing.length > 0 || extra.length > 0
  const raw = incoming.safeParse(file.settings).data
  if (!raw || !unique(raw.off) || raw.off.includes("review") || raw.off.some(s => !file.scenes.includes(s))) return
  if (common && (raw.git !== undefined || raw.review !== undefined || raw.prOnly !== undefined)) return

  const prompts: Settings["prompts"] = []
  for (const item of raw.prompts) {
    if (!file.scenes.includes(item.scene)) return
    const scene = SCENE.safeParse(item.scene).data
    if (!scene) continue
    const p = PROMPT.safeParse(item).data
    if (!p) return
    const at = { ...empty("candidate"), git: p.git }
    if (sceneGit(scene, at) !== p.git || !applies(at, scene)) return
    prompts.push(p)
  }
  if (!unique(prompts.map(p => JSON.stringify([p.scene, p.git, p.target?.program, p.target?.model])))) return
  const known = matching.flatMap(guardsOf)
  const guards = Object.entries(raw.guards ?? {})
  if (
    guards.some(
      ([g]) =>
        !known.some(k => k === g) &&
        (!different || [...PROJECT_SCENES, ...COMMON_SCENES].flatMap(guardsOf).some(k => k === g)),
    )
  )
    return
  const settings = PORTABLE.parse({
    ...raw,
    prompts,
    off: matching.filter(s => raw.off.includes(s)),
    guards: Object.fromEntries(guards.filter(([g]) => known.some(k => k === g))),
  })
  return { common, matching, missing, extra, different, settings }
}
export type Candidate = NonNullable<ReturnType<typeof inspect>>

// 作業する場面に付く worktree の守りも Git の使い方に従う。
export function combined(old: Settings, data: Candidate, keepGit: boolean): Settings {
  const take = (s: Scene) =>
    data.matching.includes(s) && !(keepGit && ["branch", "deliver", "review", "mergePR", "complete"].includes(s))
  const next = data.settings
  const guards: NonNullable<Settings["guards"]> = {}
  for (const scene of scenesOf(data.common)) {
    for (const guard of guardsOf(scene)) {
      const from = take(scene) && !(keepGit && guard === "worktreeNudge") ? next : old
      const on = from.guards?.[guard]
      if (on !== undefined) guards[guard] = on
    }
  }
  return {
    id: old.id,
    git: keepGit ? old.git : next.git,
    review: take("review") ? next.review : old.review,
    prOnly: take("complete") ? next.prOnly : old.prOnly,
    guards: Object.keys(guards).length ? guards : undefined,
    off: [...old.off.filter(s => !take(s)), ...next.off.filter(take)],
    prompts: [...old.prompts.filter(p => !take(p.scene)), ...next.prompts.filter(p => take(p.scene))],
  }
}

// 画面とホストでオブジェクトのキーの順序が違っても、比較の元が同じかを確かめる。
export function snapshot(s: Settings) {
  return JSON.stringify([
    s.git,
    s.review,
    s.prOnly,
    s.off,
    s.prompts.map(p => [p.scene, p.git, p.target?.program, p.target?.model, p.text]),
    Object.entries(s.guards ?? {}).sort(),
    s.source,
  ])
}
export const IMPORT = kit.defineAction({
  id: "workflow-import",
  title: "Import workflow",
  aiDescription: "Import workflow settings after comparison (user only).",
  target: "library",
  userOnly: true,
  history: false,
  permissionScope: "unknown",
  readsSubjects: () => [PROJECT, WORKFLOW.id, ATTACHMENT.id],
  writes: [WORKFLOW.id],
  args: z.strictObject({
    project: idRef(name),
    expected: z.string(),
    source: SOURCE,
    file: envelope.optional(),
    mail: idRef(name).optional(),
    keepGit: z.boolean(),
  }),
  run: (library, { project, expected, source, file, mail, keepGit }, ctx) => {
    if ((typeof source === "object") !== !!mail || !!mail === !!file) return { declined: "invalid workflow source" }
    const attachment = mail ? ATTACHMENT.record.safeParse(ctx.record?.(ATTACHMENT.id, mail)).data : undefined
    const candidate = inspect(attachment?.file ?? file)
    if (!candidate) return { declined: "invalid workflow" }
    const found = ctx.record?.(PROJECT, project)
    if (project === COMMON ? !mail || !candidate.common : !found || found === NO_RECORD)
      return { declined: "the project is gone" }
    if (mail && !candidate.common && z.object({ closed: z.literal(true) }).safeParse(found).success)
      return { declined: "project closed" }
    const id = candidate.common ? COMMON : project
    const stored = ctx.record?.(WORKFLOW.id, id)
    const current = stored === NO_RECORD ? empty(id) : WORKFLOW.record.safeParse(stored).data
    if (!current || snapshot(current) !== expected) return { declined: "workflow changed" }
    const record = { ...combined(current, candidate, keepGit), source }
    return { next: library, others: [{ subject: WORKFLOW.id, id, record }], result: {} }
  },
})

// 文を試す: プロジェクト from の設定か、ほかのホストから届いた設定 settings を、試験用プロジェクト project に写す。Git は使わない設定にする
export const COPY = kit.defineAction({
  id: "workflow-copy",
  title: "Copy workflow",
  aiDescription:
    "Copy the workflow settings of the project from, or the settings given, into another project, set not to use Git (user only). Give from or settings, not both. It replaces the settings of that project.",
  target: "library",
  userOnly: true,
  history: false,
  permissionScope: "unknown",
  readsPages: "meta", // ブックを開いていない窓からも、ほかのアクションと 1 つのアクションバルクで行えるように
  readsSubjects: () => [PROJECT, WORKFLOW.id],
  writes: [WORKFLOW.id],
  args: z.strictObject({ from: idRef(name).optional(), settings: PORTABLE.optional(), project: idRef(name) }),
  run: (library, { from, settings: given, project }, ctx) => {
    if ((from === undefined) === (given === undefined)) return { declined: "give from or settings, not both" }
    if ([from ?? project, project].some(id => (ctx.record?.(PROJECT, id) ?? NO_RECORD) === NO_RECORD))
      return { declined: "the project is gone" }
    const { source: _, ...settings }: Settings =
      from === undefined
        ? { ...empty(project), ...given }
        : (WORKFLOW.record.safeParse(ctx.record?.(WORKFLOW.id, from)).data ?? empty(from))
    const record: Settings = { ...settings, id: project, git: "none" }
    return { next: library, others: [{ subject: WORKFLOW.id, id: project, record }], result: {} }
  },
})
