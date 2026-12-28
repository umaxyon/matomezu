// ワークフローの書き分け、モデルの継承、利用者だけが変えられる境界
import { expect, test } from "bun:test"
import { USER } from "../../../web/src/core/actor"
import { sourceOf } from "../../../web/src/core/record-source"
import { matchRecordVersions, type Records } from "../../../web/src/core/records"
import { aiProgramOf, showRefusalIn } from "../../../web/src/plugins/base"
import {
  workroomGoOnNudgeFrom,
  workroomMergeNudgeFrom,
  workroomStallFrom,
  worktreeNudgeFrom,
} from "../../../web/src/plugins/base/stall/stall"
import { READ } from "../../../web/src/plugins/workflow/instructions"
import { MODELS } from "../../../web/src/plugins/workflow/models"
import { initial } from "../../../web/src/plugins/workflow/prompts"
import { SAVE } from "../../../web/src/plugins/workflow/save"
import {
  COMMON,
  COMMON_SCENES,
  empty,
  enabled,
  GIT,
  LIMIT,
  PROJECT_SCENES,
  promptLength,
  promptsFor,
  type Settings,
  selected,
  TIMES,
  WORKFLOW,
} from "../../../web/src/plugins/workflow/settings"
import { ai, world } from "../../project-world"
import { CORE_CATALOG } from "../../support"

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
  for (const git of ["pr", "merge"]) {
    expect(set(git).ok).toBe(true)
    expect(x.save({ ...base, scene: "deliver", git, text: git }).ok).toBe(true)
  }
  expect(x.save({ ...base, scene: "deliver", git: "pr" }).ok).toBe(false)
  expect(set("pr").ok).toBe(true)
  expect(promptsFor(x.settings(), "deliver").map(p => p.text)).toEqual(["pr"])
})
test("参加した AI が知らせたモデルだけをプログラム別に覚え、名乗っただけのモデルは残さない", () => {
  const x = setup()
  const asks = { ai: "codex-mcp-client 1.0", model: "GPT", env: "wsl", sessionName: x.b, link: "model-link" }
  const who = x.act(USER, "@matomezu/base:participant-request", asks).result?.participant as string
  expect(x.records(MODELS.id)).toHaveLength(0)
  expect(x.act(USER, "@matomezu/base:participant-accept", { workroom: x.b }, { record: who }).ok).toBe(true)
  expect(x.records(MODELS.id)).toHaveLength(0)
  expect(x.act(USER, "@matomezu/base:participant-model", { model: "test" }, { record: who }).ok).toBe(true)
  expect(x.records(MODELS.id)).toEqual([{ id: "models", models: [{ program: "Codex", model: "test" }] }])
})
test("AI の名乗りから、版を除いたプログラムの名前にする", () => {
  const names = [
    "claude-code 2.1.357",
    "codex-mcp-client 0.172.0",
    "Grok Build",
    "Grok Build 2.0.25",
    "opencode 1.0",
    "Muse Code 1.5.5",
  ]
  expect(names.map(aiProgramOf)).toEqual(["Claude", "Codex", "Grok Build", "Grok Build", "opencode", "Muse Code"])
})
test("名乗ったモデルも残していた版 1 の候補は、空にする", () => {
  const old = { id: "models", models: [{ program: "antigravity-client", model: "Gemini" }] }
  const done = matchRecordVersions(CORE_CATALOG, [{ subject: MODELS.id, id: "models", record: old, defVersion: 1 }])
  expect(done.migrated).toEqual([{ subject: MODELS.id, id: "models", record: { id: "models", models: [] } }])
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

test("全場面の初めの文が上限に収まり、確認を取り込む前に受けるときだけ、OK のあとに取り込む", () => {
  for (const git of [undefined, ...GIT])
    for (const review of TIMES) {
      const s = { ...empty("p"), git, review }
      for (const scene of [...PROJECT_SCENES, ...COMMON_SCENES]) {
        const text = initial(s, scene)
        expect(text.length).toBeGreaterThan(0)
        expect(text.length).toBeLessThanOrEqual(LIMIT)
      }
      const wait = review === "before" || review === "both"
      if (git && git !== "none") expect(initial(s, "deliver").includes("After the OK")).toBe(wait)
      if (enabled(s, "review")) {
        expect(initial(s, "review").includes("question-ask")).toBe(wait && git !== "none")
        expect(initial(s, "review")).toContain("close-request-open")
        for (const kind of ["no-changes", "delivered"])
          expect(initial(s, "review").includes(`kind:"${kind}"`)).toBe(wait && git !== "none")
      }
      if (enabled(s, "review")) expect(initial(s, "review").includes("After the OK")).toBe(wait && git !== "none")
    }
})

test("通知からの読み直しは受け手の作業、受領時の Git と専用文を使い、切った場面を省く", () => {
  const x = setup()
  const read = (event: string, admin = false) =>
    x.act(ai(x.b), READ.id, { event, program: "Codex", model: "moon", admin }).result?.instructions as string
  expect(read("work")).toBe("")
  expect(read("all")).toContain("On joining:")
  expect(read("all")).not.toContain("As administrator:")
  expect(read("all", true)).toContain("As administrator:")
  expect(read("note")).toContain("note-read")
  expect(read("message")).toContain("on this host or another")
  expect(x.save({ kind: "git", git: "pr" }).ok).toBe(true)
  const [project] = x.records<{ workingLane: string }>("@matomezu/taskboard:project")
  expect(
    x.act(USER, "@matomezu/taskboard:ticket-add", {
      project: x.project,
      name: "配信",
      lane: project!.workingLane,
      assignees: [x.b],
    }).ok,
  ).toBe(true)
  expect(x.save({ kind: "git", git: "none" }).ok).toBe(true)
  const text = '改行\n"引用"'
  expect(x.save({ ...base, target: { program: "Codex", model: "moon" }, text }).ok).toBe(true)
  expect(x.save({ ...base, scene: "refresh", on: false, text: null }).ok).toBe(true)
  const work = read("work")
  expect(work).toContain(JSON.stringify(text))
  expect(work).not.toContain("\n")
  expect(work).toContain("Before pushing to GitHub")
  expect(work).toContain("open a PR")
  expect(work).toContain("do not edit files the answer could change")
  expect(work).not.toContain("Long conversations")
  expect(work).not.toContain("When stalled")
  expect(read("stall")).toContain("When stalled")
  expect(read("all")).toContain(work)
  expect(x.save({ ...base, scene: "review", review: "never", text: null }).ok).toBe(true)
  expect(read("work")).not.toContain("Review (")
})

test("守りは初めの値と違う物だけを残し、利用者だけが変えられる。止めた催促は送らず、停滞の印は残す", () => {
  const x = setup()
  const [project] = x.records<{ workingLane: string }>("@matomezu/taskboard:project")
  const ticket = x.act(USER, "@matomezu/taskboard:ticket-add", {
    project: x.project,
    name: "鳥",
    lane: project!.workingLane,
    assignees: [x.b],
  }).result?.ticket as string
  expect(x.act(ai(x.b), "@matomezu/taskboard:ticket-start", {}, { record: ticket }).ok).toBe(true)
  const facts = { alive: true, askingPermission: false }
  const src = () => sourceOf(x.now().records as Records)
  const merge = () => workroomMergeNudgeFrom(CORE_CATALOG, src(), x.b, facts, { branch: "feat/x", only: 1 }).nudge
  const goOn = () => workroomGoOnNudgeFrom(CORE_CATALOG, src(), x.b, facts).nudge
  const worktree = () =>
    worktreeNudgeFrom(CORE_CATALOG, src(), { workroom: x.b, name: "b" }, { workroom: x.b, name: "b" }).editor !==
    undefined
  const stall = () =>
    workroomStallFrom(
      CORE_CATALOG,
      src(),
      x.b,
      { ...facts, calledAt: "2026-12-07T00:00:00.000Z" },
      Date.parse("2026-12-07T00:20:00.000Z"),
    )
  expect([merge(), goOn(), worktree()]).toEqual([true, true, true])
  expect(stall()).toMatchObject({ stalled: true, notice: expect.stringContaining("A-0001"), plugin: "@matomezu/base" })

  expect(
    x.act(ai(x.b), SAVE.id, { project: x.project, change: { kind: "guard", guard: "goOnNudge", on: false } }).ok,
  ).toBe(false)
  expect(x.save({ kind: "guard", guard: "goOnNudge", on: false }).ok).toBe(true)
  expect(x.settings().guards).toEqual({ goOnNudge: false })
  expect([merge(), goOn()]).toEqual([true, false])
  expect(stall()).toEqual({ stalled: true })

  expect(x.save({ kind: "guard", guard: "mergeNudge", on: false }).ok).toBe(true)
  expect(x.save({ kind: "guard", guard: "goOnNudge", on: true }).ok).toBe(true)
  expect(x.settings().guards).toEqual({ mergeNudge: false })
  expect([merge(), goOn()]).toEqual([false, true])
  expect(x.save({ kind: "guard", guard: "mergeNudge", on: true }).ok).toBe(true)
  expect(x.settings()).not.toHaveProperty("guards")
  expect(x.save({ kind: "guard", guard: "worktreeNudge", on: false }).ok).toBe(true)
  expect([merge(), goOn(), worktree()]).toEqual([true, true, false])
})

test("AI に画面を開かせない守りは全プロジェクト共通で初めから On。Off にすると show を断らない", () => {
  const x = setup()
  const refusal = () => showRefusalIn(CORE_CATALOG, sourceOf(x.now().records as Records), x.b)
  expect(refusal()).toEqual({
    plugin: "@matomezu/workflow",
    detail: expect.stringContaining("@matomezu/base:mail-send"),
  })
  expect(x.save({ kind: "guard", guard: "showByMail", on: false }).ok).toBe(true)
  expect(x.settings(COMMON).guards).toEqual({ showByMail: false })
  expect(x.settings()).toEqual({ ...empty(x.project), review: "both" })
  expect(refusal()).toBeUndefined()
})

test("Git の方式と PR の担当範囲に必要な指示だけを渡す。範囲を戻すと専用文も戻る", () => {
  for (const git of GIT) {
    const x = setup()
    expect(x.save({ kind: "git", git }).ok).toBe(true)
    const [project] = x.records<{ workingLane: string }>("@matomezu/taskboard:project")
    expect(
      x.act(USER, "@matomezu/taskboard:ticket-add", {
        project: x.project,
        name: "対象",
        lane: project!.workingLane,
        assignees: [x.b],
      }).ok,
    ).toBe(true)
    const read = () =>
      x.act(ai(x.b), READ.id, { event: "work", program: "Codex", admin: false }).result?.instructions as string
    expect(read().includes("Prepare branch:")).toBe(git === "merge" || git === "pr")
    expect(read().includes("Check PR merge:")).toBe(git === "pr")
    expect(read()).toContain("Settings take precedence")
    expect(read()).toContain("Completion:")
    const scope = { ...base, git, scene: "complete", text: null, prOnly: true }
    if (git !== "pr") {
      expect(x.save(scope).ok).toBe(false)
      continue
    }
    expect(x.save({ ...base, git, scene: "mergePR", text: "確認用の文" }).ok).toBe(true)
    expect(read()).toContain("Only merge when the user explicitly requests it for this PR")
    expect(x.save({ ...base, git, scene: "mergePR", on: false, text: "確認用の文" }).ok).toBe(true)
    expect(read()).not.toContain("確認用の文")
    expect(read()).toContain("Only merge when the user explicitly requests it for this PR")
    expect(x.save({ ...base, git, scene: "mergePR", text: "確認用の文" }).ok).toBe(true)
    expect(x.save(scope).ok).toBe(true)
    expect(read()).not.toContain("確認用の文")
    expect(read()).toContain("PR submission")
    expect(x.save({ ...scope, prOnly: false }).ok).toBe(true)
    expect(read()).toContain("確認用の文")
    expect(read()).toContain("confirmed merge")
  }
})

test("Git なしでは保存済みの前後指定にもかかわらず結果と確認を一度に送り、確認なしなら完了郵便を使う", () => {
  const x = setup()
  expect(x.save({ kind: "git", git: "none" }).ok).toBe(true)
  const [project] = x.records<{ workingLane: string }>("@matomezu/taskboard:project")
  expect(
    x.act(USER, "@matomezu/taskboard:ticket-add", {
      project: x.project,
      name: "報告",
      lane: project!.workingLane,
      assignees: [x.b],
    }).ok,
  ).toBe(true)
  const read = () =>
    x.act(ai(x.b), READ.id, { event: "work", program: "Codex", admin: false }).result?.instructions as string
  expect(x.save({ ...base, scene: "deliver", git: "none" }).ok).toBe(false)
  for (const review of TIMES) {
    expect(x.save({ ...base, scene: "review", text: null, review }).ok).toBe(true)
    const work = read()
    expect(work).not.toContain("Delivery:")
    expect(work).not.toContain("Review (")
    if (review === "never") {
      expect(work).not.toContain("Review:")
      expect(work).toContain("ticket-complete")
    } else {
      expect(work.match(/Review:/g)).toHaveLength(1)
      expect(work).toContain("Include the result in this request")
      expect(work).not.toContain("ticket-complete")
    }
  }
})

test("promptLength は文字数・上限・超過文字数を返す", () => {
  expect(promptLength("")).toEqual({ count: 0, limit: LIMIT, over: 0 })
  expect(promptLength("a".repeat(LIMIT))).toEqual({ count: LIMIT, limit: LIMIT, over: 0 })
  expect(promptLength("a".repeat(LIMIT + 12))).toEqual({ count: LIMIT + 12, limit: LIMIT, over: 12 })
})
