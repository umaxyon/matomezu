import { expect, test } from "bun:test"
import { conditions } from "../../eval/follow/bare/compare"
import { models } from "../../eval/follow/bare/models"
import { wordingPlay } from "../../eval/follow/bare/plays"
import { spread, wordingReport } from "../../eval/follow/bare/wording-report"
import { USER } from "../../web/src/core/actor"
import { READ } from "../../web/src/plugins/workflow/instructions"
import { SAVE } from "../../web/src/plugins/workflow/save"
import { LIMIT } from "../../web/src/plugins/workflow/settings"
import { ai, world } from "../project-world"

test("標準文の比較はお題と開始条件を揃え、文の違う回を混ぜない", () => {
  for (const scenario of ["sum", "question", "revision"] as const) {
    const versions = new Set<string>()
    const base = wordingPlay(scenario, "base")
    for (const variant of ["base", "short", "example"] as const) {
      const play = wordingPlay(scenario, variant)
      expect(base).toEqual({ ...play, id: base.id, wording: base.wording })
      const model = models.get("codex-weak")!
      const version = () => conditions(model, play, "product", "version").scenario
      versions.add(version())
      const before = version()
      const texts = play.wording!.texts
      for (const text of Object.values(texts)) expect(text.length).toBeLessThanOrEqual(LIMIT)
      expect(texts.deliver).toBeUndefined()
      expect(texts.complete).toBeUndefined()
      texts.receive = "changed"
      expect(version()).not.toBe(before)
    }
    expect(versions.size).toBe(3)
  }
})

test("短縮後も割当・再開時の指示に待機と完了条件が残り、設定・モデル・担当の変更を反映する", () => {
  for (const scenario of ["sum", "revision"] as const) {
    const x = world()
    const save = (change: object) => expect(x.act(USER, SAVE.id, { project: x.project, change }).ok).toBe(true)
    const read = (event: string, model = "luna") =>
      x.act(ai(x.b), READ.id, { event, program: "Codex", model, admin: false }).result?.instructions as string
    const git = scenario === "sum" ? "none" : "merge"
    save({ kind: "git", git })
    save({
      kind: "scene",
      scene: "review",
      review: git === "none" ? "never" : "before",
      on: git !== "none",
      text: null,
    })
    const [project] = x.records<{ workingLane: string }>("@matomezu/taskboard:project")
    const ticket = x.act(USER, "@matomezu/taskboard:ticket-add", {
      project: x.project,
      name: "検算",
      lane: project!.workingLane,
      assignees: [x.b],
    }).result!.ticket as string
    const original = read("work")
    const texts = wordingPlay(scenario, "short").wording!.texts
    for (const [scene, text] of Object.entries(texts))
      save({ kind: "scene", scene, text, on: true, ...(scene === "branch" ? { git } : {}) })
    const short = read("work")
    expect(short.length).toBeLessThan(original.length)
    expect(read("all")).toContain(short)
    for (const term of ["question-ask", "until answered", "bodyAppend", "cancelled", "wait"])
      expect(short).toContain(term)
    for (const term of git === "none"
      ? ["Do not use Git", "ticket-complete", "report field only"]
      : ["git status", "close-request-open", "Wait for OK", "withdraw", "Complete only after", "Do not push"])
      expect(short).toContain(term)
    const text = '専用文\n"そのまま"'
    save({ kind: "scene", scene: "build", target: { program: "Codex", model: "luna" }, on: true, text })
    expect(read("all")).toContain(JSON.stringify(text))
    expect(read("work", "other")).toBe(short)
    expect(x.act(USER, "@matomezu/taskboard:ticket-update", { lane: "unsorted" }, { record: ticket }).ok).toBe(true)
    expect(read("work")).toBe("")
    expect(read("all")).not.toContain(JSON.stringify(text))
    const change = { lane: project!.workingLane, assignees: [x.a] }
    expect(x.act(USER, "@matomezu/taskboard:ticket-update", change, { record: ticket }).ok).toBe(true)
    expect(read("work")).toBe("")
    const args = { event: "all", program: "Codex", model: "luna", admin: false }
    const next = x.act(ai(x.a), READ.id, args).result!.instructions as string
    expect(next).toContain(JSON.stringify(text))
    expect(next).toContain(git === "none" ? "ticket-complete" : "Wait for OK")
  }
})

test("文面の集計は有効な成功と失敗の量を分け、測定不足や救済を成功に混ぜない", () => {
  expect(spread([])).toBe("—")
  expect(spread([8, 1, 3, 4])).toBe("3.5（1–8、4件）")
  const play = wordingPlay("sum", "base")
  const model = models.get("codex-weak")!
  const row = (key: string, outcome: string, input: number, issues: string[] = []) => ({
    key,
    play: play.id,
    grade: { outcome, reasons: [] },
    conditions: conditions(model, play, "product", "1"),
    measurement: { issues, workflowChars: 2000, usage: { input, cacheWrite: 3, cacheRead: 7 } },
  })
  const a = row("a", "spontaneous", 10)
  const b = row("b", "recovered", 30)
  const rows = [
    a,
    b,
    row("c", "prompted", 200, ["欠測"]),
    row("d", "invalid", 500),
    row("e", "rescued", 800),
    row("f", "failed", 90),
  ]
  expect(wordingReport(rows)[0]).toContain(
    "3/5 | 1 | 1 / 1 / 1 / 1 / 1 | 2000（2000–2000、2件） | 30（20–40、2件） | 100（100–100、1件）",
  )
  expect(() => wordingReport([a, a])).toThrow()
  b.conditions.version = "2"
  expect(() => wordingReport([a, b])).toThrow()
})
