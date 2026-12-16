// ワークフローの書き分け、モデルの継承、利用者だけが変えられる境界
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { MODELS } from "../../../web/src/plugins/workflow/models"
import {
  COMMON,
  enabled,
  promptsFor,
  SAVE,
  type Settings,
  selected,
  WORKFLOW,
} from "../../../web/src/plugins/workflow/settings"
import { ai, world } from "../project-glossary/world"

function setup() {
  const x = world()
  const save = (change: object) => x.act(USER, SAVE.id, { project: x.project, change })
  const settings = (id = x.project) => x.records<Settings>(WORKFLOW.id).find(r => r.id === id)!
  return { ...x, save, settings }
}
const base = { kind: "scene", scene: "build", text: "標準", on: true }
test("プロジェクト別と共通。利用者だけが変更でき、空白と長すぎる文は断る", () => {
  const x = setup()
  expect(x.act(ai(x.a), SAVE.id, { project: x.project, change: base }).ok).toBe(false)
  for (const text of ["   ", "a".repeat(601)]) expect(x.save({ ...base, text }).ok).toBe(false)
  expect(x.save({ ...base, text: "a".repeat(600) })).toMatchObject({ ok: true })
  expect(x.save({ ...base, scene: "note", on: false }).ok).toBe(true)
  expect(enabled(x.settings(COMMON), "note")).toBe(false)
  expect(enabled(x.settings(), "note")).toBe(true)
  expect(x.save({ ...base, scene: "review", review: "never", text: null }).ok).toBe(true)
  expect(enabled(x.settings(), "review")).toBe(false)
})
test("モデル、プログラム、標準の順。専用の文を消すと元に戻る", () => {
  const x = setup()
  const target = { program: "Codex", model: "test" }
  const shown = () => selected(promptsFor(x.settings(), "build"), target)?.text
  for (const [dest, text] of [
    [undefined, "A"],
    [{ program: "Codex" }, "B"],
    [target, "C"],
  ] as const) {
    expect(x.save({ ...base, target: dest, text }).ok).toBe(true)
    expect(shown()).toBe(text)
  }
  expect(x.save({ ...base, target, text: null }).ok).toBe(true)
  expect(shown()).toBe("B")
  expect(selected(promptsFor(x.settings(), "build"), { program: "Claude", model: "test" })?.text).toBe("A")
})
test("取り込む文は Git の選択ごと。古い選択で保存しない", () => {
  const x = setup()
  const set = (git: string) => x.save({ kind: "git", git })
  for (const git of ["pr", "none"]) {
    expect(set(git).ok).toBe(true)
    expect(x.save({ ...base, scene: "deliver", git, text: git }).ok).toBe(true)
  }
  expect(x.save({ ...base, scene: "deliver", git: "pr" }).ok).toBe(false)
  expect(set("pr").ok).toBe(true)
  expect(promptsFor(x.settings(), "deliver").map(p => p.text)).toEqual(["pr"])
})
test("参加を許可したモデルだけをプログラム別に覚える", () => {
  const x = setup()
  const asks = { ai: "codex-mcp-client 1.0", model: "test", env: "wsl", sessionName: x.b, link: "model-link" }
  const who = x.act(USER, "@matomezu/base:participant-request", asks).result?.participant as string
  expect(x.records(MODELS.id)).toHaveLength(0)
  expect(x.act(USER, "@matomezu/base:participant-accept", { workroom: x.b }, { record: who }).ok).toBe(true)
  expect(x.records(MODELS.id)).toEqual([{ id: "models", models: [{ program: "Codex", model: "test" }] }])
})

test("Git の選択を変えても受けたチケットの選択は変わらず、次のチケットから切り替わる", () => {
  const x = setup()
  const [project] = x.records<{ workingLane: string }>("@matomezu/taskboard:project")
  const add = (name: string) =>
    x.act(USER, "@matomezu/taskboard:ticket-add", {
      project: x.project,
      name,
      lane: project!.workingLane,
      assignees: [x.b],
    }).result?.ticket
  const assigned = () => x.records("@matomezu/workflow:assignment")
  expect(x.save({ kind: "git", git: "merge" }).ok).toBe(true)
  const first = add("一つ目")
  expect(assigned()).toEqual([{ id: x.b, ticket: first, git: "merge" }])
  expect(x.save({ kind: "git", git: "pr" }).ok).toBe(true)
  expect(assigned()).toEqual([{ id: x.b, ticket: first, git: "merge" }])
  expect(x.act(USER, "@matomezu/taskboard:ticket-update", { lane: "unsorted" }, { record: first as string }).ok).toBe(
    true,
  )
  expect(assigned()).toHaveLength(0)
  const second = add("二つ目")
  expect(assigned()).toEqual([{ id: x.b, ticket: second, git: "pr" }])
})
