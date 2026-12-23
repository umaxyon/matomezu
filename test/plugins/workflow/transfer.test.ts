// 画面と保存の両方で使う書き出し、場面の照合、利用者だけの確定
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { comparisonRows } from "../../../web/src/plugins/workflow/comparison"
import { SAVE } from "../../../web/src/plugins/workflow/save"
import { COMMON, empty, type Settings, WORKFLOW } from "../../../web/src/plugins/workflow/settings"
import {
  COPY,
  combined,
  DISTRIBUTED,
  exported,
  IMPORT,
  inspect,
  snapshot,
} from "../../../web/src/plugins/workflow/transfer"
import { ai, world } from "../../project-world"

const original: Settings = {
  id: "private-project",
  git: "pr",
  review: "never",
  prOnly: true,
  off: ["ask"],
  source: "@example/team:work",
  prompts: [
    { scene: "branch", git: "merge", target: { program: "Codex", model: "test" }, text: "branch" },
    { scene: "answer", text: "reply" },
  ],
  guards: { reportChecks: false, worktreeNudge: false },
}
test("ファイルと配布値で同じ設定。名前、識別子、取り込み元は含めない", () => {
  const json = JSON.stringify(exported(original))
  expect(json).not.toContain(original.id)
  expect(json).not.toContain(original.source!)
  const file = JSON.parse(json)
  const plugin = DISTRIBUTED.value.parse(file)
  expect(inspect(plugin)).toEqual(inspect(file))
  const imported = combined(empty("new"), inspect(plugin)!, false)
  expect(JSON.parse(JSON.stringify(exported(imported)))).toEqual(file)
  expect(imported.id).toBe("new")
})
test("版と場面が違うときは片側だけにある場面を置き換えない。Git を残す場合は関連の守りも残す", () => {
  const file = exported(original)
  const data = inspect({
    ...file,
    version: 2,
    scenes: [...file.scenes.filter(s => s !== "refresh"), "new"],
    settings: { ...file.settings, prompts: [...original.prompts, { scene: "new", future: true, git: "future" }] },
  })!
  expect(data.missing).toEqual(["refresh"])
  expect(data.extra).toEqual(["new"])
  const before: Settings = {
    id: "p",
    off: [],
    git: "merge",
    review: "both",
    prompts: [
      { scene: "refresh", text: "old" },
      { scene: "complete", git: "merge", text: "merge" },
    ],
  }
  const kept = combined(before, data, true)
  expect(kept).toMatchObject({
    git: "merge",
    review: "both",
    off: ["ask"],
    prompts: [...before.prompts, original.prompts[1]],
  })
  expect(kept.guards).toBeUndefined()
  expect(combined(before, data, false)).toMatchObject({
    git: "pr",
    review: "never",
    prompts: [before.prompts[0], ...original.prompts],
  })
})
test("範囲違い・重複・壊れたデータは拒否", () => {
  const file = exported(original)
  for (const settings of [
    { id: "secret" },
    { guards: { showByMail: false } },
    { off: ["note"] },
    { prompts: [...original.prompts, ...original.prompts] },
    { prompts: [{ scene: "ask", git: "merge", text: "bad" }] },
    { prompts: [{ scene: "ask", text: "x".repeat(601) }] },
  ]) {
    expect(inspect({ ...file, settings: { ...file.settings, ...settings } })).toBeUndefined()
  }
  expect(inspect({ ...file, scope: "common" })).toBeUndefined()
  expect(inspect({ ...file, scenes: ["ask", "ask"] })).toBeUndefined()
})
test("AI は取り込めず、確認後に別の窓で設定が変わったら上書きしない。共通とは別々に保存", () => {
  const x = world()
  const project = x.project
  const args = {
    project,
    expected: snapshot({ ...empty(project), review: "both" }),
    source: "file",
    file: exported(original),
    keepGit: false,
  }
  expect(x.act(ai(x.a), IMPORT.id, args).ok).toBe(false)
  expect(x.act(USER, IMPORT.id, args)).toMatchObject({ ok: true })
  expect(x.act(USER, IMPORT.id, args).ok).toBe(false)
  const before = x.records<Settings>(WORKFLOW.id)[0]!
  expect(before).toMatchObject({ id: project, source: "file", git: "pr" })
  expect(x.act(USER, SAVE.id, { project, change: { kind: "git", git: "none" } }).ok).toBe(true)
  expect(x.act(USER, IMPORT.id, { ...args, expected: snapshot(before) }).ok).toBe(false)
  expect(
    x.act(USER, IMPORT.id, {
      ...args,
      expected: snapshot(empty(COMMON)),
      file: exported({ ...empty(COMMON), off: ["join"] }),
    }),
  ).toMatchObject({
    ok: true,
  })
  expect(x.records<Settings>(WORKFLOW.id)).toMatchObject([
    { id: project, git: "none" },
    { id: COMMON, off: ["join"] },
  ])
})

test("Git なしの確認時期と保存値を区別し、消える専用文も比較する", () => {
  const after: Settings = { ...empty("p"), git: "none", review: "both" }
  const { left, right, keys } = comparisonRows(key => key, after, original, true)
  expect(right.get("review")?.value).toBe("before · Stored · both")
  expect(right.get("branch")?.value).toContain("Inactive")
  expect(keys.some(k => left.get(k)?.value.endsWith("\nbranch") && !right.has(k))).toBe(true)
  expect([...comparisonRows(key => key, after).right.values()].some(row => row.value.includes("Initial"))).toBe(false)
})
test("写すと、出どころと Git の使い方を除いた設定がそのまま入り、元は変わらない。AI は写せない", () => {
  const x = world()
  const change = (c: object) => expect(x.act(USER, SAVE.id, { project: x.project, change: c }).ok).toBe(true)
  change({ kind: "scene", scene: "ask", text: "聞く", on: true })
  change({ kind: "git", git: "pr" })
  const added = x.act(USER, "@matomezu/taskboard:project-add", { name: "写し先" }) as { result?: { project?: string } }
  const project = added.result?.project as string
  const args = { from: x.project, project }
  const settingsOf = (id: string) => x.records<Settings>(WORKFLOW.id).find(s => s.id === id)
  const before = settingsOf(x.project)
  expect(x.act(ai(x.a), COPY.id, args).ok).toBe(false)
  expect(x.act(USER, COPY.id, { ...args, from: "gone" }).ok).toBe(false)
  expect(x.act(USER, COPY.id, args)).toMatchObject({ ok: true })
  const { source: _, ...rest } = before as Settings
  expect(settingsOf(project)).toEqual({ ...rest, id: project, git: "none" })
  expect(settingsOf(x.project)).toEqual(before as Settings)
})
