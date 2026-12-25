// ワークフローの設定を保存するアクション（利用者だけ）と、AI がそれを利用者に頼むときに変わる所
import { z } from "zod"
import { idRef, NO_RECORD, parsedRecord } from "../../plugin-api"
import { proposable, proposedChange } from "../base"
import { kit } from "./kit"
import { promptText } from "./prompts"
import {
  CHANGE,
  COMMON,
  changed,
  empty,
  enabled,
  type Git,
  GUARDS,
  isCommon,
  PROJECT,
  type Scene,
  SETTINGS,
  type Settings,
  sameTarget,
  sceneGit,
  WORKFLOW,
} from "./settings"

const SAVE_ARGS = z.strictObject({ project: idRef(z.string().min(1)), change: CHANGE })
// 変更 change を書く設定の id（全プロジェクト共通の場面と、その場面の守りなら COMMON）
function settingsIdOf(project: string, change: z.infer<typeof CHANGE>): string {
  const scene =
    change.kind === "scene" ? change.scene : change.kind === "guard" ? GUARDS[change.guard].scene : undefined
  return scene && isCommon(scene) ? COMMON : project
}

// 場面の名前（取り込む場面は、Git の選択ごとに言い方が違う）
const DELIVER_TITLES = {
  direct: kit.message("commit"),
  merge: kit.message("integrate"),
  pr: kit.message("submit"),
  none: kit.message("deliver"),
} as const satisfies Record<Git, string>
const SCENE_TITLES = {
  receive: kit.message("receive"),
  ask: kit.message("ask"),
  answer: kit.message("answer"),
  branch: kit.message("branch"),
  build: kit.message("build"),
  review: kit.message("review"),
  deliver: kit.message("deliver"),
  mergePR: kit.message("mergePR"),
  complete: kit.message("complete"),
  stall: kit.message("stall"),
  refresh: kit.message("refresh"),
  join: kit.message("join"),
  admin: kit.message("admin"),
  note: kit.message("note"),
  message: kit.message("message"),
} as const satisfies Record<Scene, string>

// 設定 s から、変更 c の場面・対象のプロンプト 1 つを除いた残りの全部（書いていない事と、初めの値を書いた事は同じ。項目を足したら、ここにも足す）
function othersOf(s: Settings, c: Extract<z.infer<typeof CHANGE>, { kind: "scene" }>): string {
  return JSON.stringify({
    id: s.id,
    git: s.git,
    review: s.review ?? "before",
    prOnly: s.prOnly ?? false,
    guards: s.guards ?? {},
    off: [...s.off].sort(),
    source: s.source,
    prompts: s.prompts.filter(p => p.scene !== c.scene || p.git !== c.git || !sameTarget(p.target, c.target)),
  } satisfies { [K in keyof Required<Settings>]: unknown })
}

// AI が利用者に頼めるのは、場面のプロンプトの文だけ（守り・Git・場面の入り切り・確認の時期・PR までかは頼めない。どれも今のままになる引数でなければ断る）
const PROPOSABLE_SAVE = proposable(SAVE_ARGS, {
  reads: ({ project, change }) => [
    { subject: PROJECT, id: project },
    { subject: WORKFLOW.id, id: settingsIdOf(project, change) },
  ],
  changes: ({ project, change }, _on, read) => {
    const found = read.record(PROJECT, project) as { name?: unknown } | typeof NO_RECORD
    if (project === COMMON || found === NO_RECORD) return { declined: "the project is gone" }
    if (change.kind !== "scene")
      return { declined: "you can ask only for the prompt text of a scene (change.kind scene)" }
    const id = settingsIdOf(project, change)
    const old = parsedRecord(WORKFLOW, read.record(WORKFLOW.id, id))
    const now = old === NO_RECORD ? empty(id) : old
    const next = changed(now, change)
    if (!next)
      return {
        declined: `this scene is not used now, or git is wrong: change.git must be ${sceneGit(change.scene, now) ?? "left out"} for this scene`,
      }
    const { scene, target } = change
    const same = othersOf(now, change) === othersOf(next, change)
    if (!same)
      return {
        declined: `you can ask only for the prompt text: give on ${enabled(now, scene)}${scene === "review" ? `, review ${now.review ?? "before"}` : ""}, and leave prOnly out`,
      }
    // AI に渡る文で比べる（保存していない場面は、標準の文か、程度の広い対象の文が渡る）
    return proposedChange(
      [
        id === COMMON
          ? { message: kit.message("Common") }
          : { message: kit.message("Workflow of {name}"), params: { name: String(found.name ?? "") } },
        { message: scene === "deliver" && now.git ? DELIVER_TITLES[now.git] : SCENE_TITLES[scene] },
        ...(target
          ? [{ text: [target.program, ...(target.model === undefined ? [] : [target.model])].join(" ") }]
          : []),
        { message: kit.message("Prompt") },
      ],
      { text: promptText(now, scene, target) },
      { text: promptText(next, scene, target) },
    )
  },
})
export const SAVE = kit.defineAction({
  id: "workflow-save",
  title: "Save workflow",
  aiDescription:
    'Save a workflow setting of a project (only the user). You can ask for one prompt text: change {"kind": "scene", "scene", "text", "on": as it is now, "git": the project\'s Git choice, only for the scenes branch, deliver, mergePR and complete, "target": {"program", "model"}, only for a text for one AI program or model}. text null goes back to the standard text. The scenes join, admin, note and message are shared by all projects. Read the texts now with @matomezu/workflow:workflow-read.',
  target: "library",
  userOnly: true,
  history: false,
  permissionScope: "unknown",
  readsPages: "meta",
  readsSubjects: () => [PROJECT, WORKFLOW.id],
  writes: [WORKFLOW.id],
  args: SAVE_ARGS,
  proposable: PROPOSABLE_SAVE,
  run: (library, { project, change }, ctx) => {
    const found = ctx.record?.(PROJECT, project)
    if (project === COMMON || found === NO_RECORD || !found) return { declined: "the project is gone" }
    const id = settingsIdOf(project, change)
    const old = SETTINGS.safeParse(ctx.record?.(WORKFLOW.id, id))
    const record = changed(old.success ? old.data : empty(id), change)
    if (!record) return { declined: "the Git choice changed" }
    return { next: library, others: [{ subject: WORKFLOW.id, id, record }], result: {} }
  },
})
