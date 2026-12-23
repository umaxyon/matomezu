// ワークフローの試験のダイアログ: 合格の条件を足して始めるまで、始められない時、これまでの結果の並びと中身、入り口のボタン
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import type { Unfinished } from "../../../web/src/core/unfinished"
import { TRIAL, type Trial, WORKFLOW_RESULT, type WorkflowResult } from "../../../web/src/plugins/model-trial/trial"
import type { Candidate } from "../../../web/src/plugins/model-trial/venue"
import { WORKFLOW_TRIAL_DIALOG } from "../../../web/src/plugins/model-trial/workflow-dialog"
import { draftOf, TRIED_SCENES, triedIn } from "../../../web/src/plugins/model-trial/workflow-part"
import { lastConditionsOf, workflowRowsOf } from "../../../web/src/plugins/model-trial/workflow-rows"
import { renderScreen } from "../../screen"

afterEach(cleanup)

const WORKFLOW = "@matomezu/workflow:workflow"
const day = (n: number) => `2026-12-${n}T01:00:00.000Z`
type Run = WorkflowResult["runs"][number]
// 全部の場面ができ、報告が「できた」だった回
const run = (n: number, more: Partial<Run> = {}): Run => ({
  startedAt: day(n),
  endedAt: day(n),
  scenes: [...TRIED_SCENES],
  conditions: [],
  steps: {
    nudges: [],
    sheets: [],
    asked: { at: day(n), question: "何時からですか" },
    finished: { at: day(n), requested: true, report: "できた", notice: "Notice: Room 2, 19:30" },
  },
  received: "before",
  ...more,
})
const result = (id: string, model: string, runs: Run[], more: Partial<WorkflowResult> = {}): WorkflowResult => ({
  id,
  project: "p",
  program: "Claude",
  model,
  text: "t",
  runs,
  ...more,
})

test("結果は、選んでいる AI・参加している AI・ほかの順で、同じ組は新しい順。初めの条件は最後の回の物", () => {
  const ai = (participant: string, model: string) =>
    ({ participant, program: "Claude", model, effort: "low" }) as Candidate
  const chosen = ai("p1", "small")
  const conditions = [{ kind: "within" as const, count: 50 }]
  const results = [
    result("gone", "gone", [run(20)]),
    result("other", "other", [run(11)], { effort: "low" }),
    result("mine-old", "small", [run(10)], { effort: "low", text: "before" }),
    result("mine", "small", [run(12, { interrupted: "stopped" }), run(9)], { effort: "low" }),
    result("last", "last", [run(21, { conditions })]),
  ]
  const rows = workflowRowsOf(results, [chosen, ai("p2", "other")], chosen)
  expect(rows.map(r => r.result.id)).toEqual(["mine-old", "mine", "other", "last", "gone"])
  expect(rows.map(r => r.score)).toEqual([100, 100, 100, 100, 100])
  expect(lastConditionsOf(results)).toEqual(conditions)
  expect(lastConditionsOf([])).toEqual([])
})

type Done = { ok: boolean; result?: Record<string, string> }

function opened() {
  const store = renderScreen()
  const send = store.actions.perform as unknown as (id: string, args: unknown, on?: { record: string }) => Done
  const perform = (id: string, args: unknown, on?: { record: string }): Record<string, string> => {
    let done: Done = { ok: false }
    act(() => {
      done = send(id, args, on)
    })
    expect(done).toMatchObject({ ok: true })
    return done.result ?? {}
  }
  const base = (id: string) => `@matomezu/base:${id}`
  const { participant = "" } = perform(base("participant-request"), {
    ai: "claude-code 2.1",
    model: "haiku",
    env: "wsl",
    sessionName: "",
    link: "L",
  })
  const { workroom } = perform(base("workroom-add"), { name: "すずめ", bird: base("bird-kind-inko") })
  perform(base("participant-accept"), { workroom }, { record: participant })
  const { project = "" } = perform("@matomezu/taskboard:project-add", { name: "本物" })
  const rows = <T,>(kind: string) => (store.state.getState().records[kind] ?? {}) as Record<string, T>
  return {
    perform,
    project,
    carried: () => store.unfinishedToCarry(),
    hold: (u: Unfinished) => store.holdUnfinished(u),
    trials: () => Object.values(rows<Trial>(TRIAL.id)),
    text: () => triedIn(rows(WORKFLOW)[project]).text,
    write: (records: WorkflowResult[]) =>
      act(() => {
        const state = store.state as unknown as { setState(f: (s: { records: object }) => object): void }
        state.setState(s => ({
          records: { ...s.records, [WORKFLOW_RESULT.id]: Object.fromEntries(records.map(r => [r.id, r])) },
        }))
      }),
    open: () => act(() => store.actions.openDialog("s1", WORKFLOW_TRIAL_DIALOG.id, { project })),
  }
}
const dialog = () => within(screen.getByRole("dialog", { name: "ワークフローの試験" }))
const start = () => dialog().getByRole("button", { name: "開始する" }) as HTMLButtonElement

test("条件を足して始めると、その条件と場面で試験が進み、やめると結果の行を開く。言葉の無い条件があれば始められない", () => {
  const x = opened()
  x.open()
  expect(dialog().getByText("このプロジェクトの文は、まだ試していません")).toBeTruthy()
  const add = (kind: string) =>
    fireEvent.change(dialog().getByRole("combobox", { name: "合格の条件を足す" }), { target: { value: kind } })
  add("within")
  add("excludes")
  expect(start().disabled).toBe(true)
  fireEvent.change(dialog().getByRole("textbox", { name: "報告に … を含まない" }), { target: { value: "たぶん" } })
  expect(start().disabled).toBe(false)
  fireEvent.click(start())
  const [trial] = x.trials()
  expect(trial?.workflow).toMatchObject({
    project: x.project,
    text: x.text(),
    scenes: [...TRIED_SCENES],
    conditions: [
      { kind: "within", count: 200 },
      { kind: "excludes", words: "たぶん" },
    ],
  })
  expect(trial?.project).not.toBe(x.project)
  expect(dialog().getByText("ワークフローの試験中: 作業しています")).toBeTruthy()
  expect(dialog().queryByRole("combobox", { name: "合格の条件を足す" })).toBeNull()
  fireEvent.click(dialog().getByRole("button", { name: "試験をやめる" }))
  expect(x.trials()).toEqual([])
  expect(dialog().getByRole("button", { name: "haiku" }).getAttribute("aria-expanded")).toBe("true")
  expect(dialog().getByText(/あなたが試験をやめました/)).toBeTruthy()
  // やめたあとも、試した条件が残る
  expect((dialog().getByRole("textbox", { name: "報告に … を含まない" }) as HTMLInputElement).value).toBe("たぶん")
})

test("書きかけの条件は、窓を読み直しても戻る。言葉が空の条件も戻り、読めない書きかけは使わない", () => {
  const before = opened()
  before.open()
  const add = (kind: string) =>
    fireEvent.change(dialog().getByRole("combobox", { name: "合格の条件を足す" }), { target: { value: kind } })
  add("includes")
  fireEvent.change(dialog().getByRole("textbox", { name: "報告に … を含む" }), { target: { value: "変えた所" } })
  add("excludes")
  const carried = before.carried()
  expect(carried).toHaveLength(1)
  cleanup()
  // 読み直した窓のプロジェクトは作り直した物なので、向け先だけを合わせる
  const reload = (text?: string) => {
    const after = opened()
    const on = { record: { kind: "@matomezu/taskboard:project", id: after.project } }
    act(() => {
      for (const u of carried) after.hold({ ...u, on, ...(text === undefined ? {} : { text }) })
    })
    after.open()
  }
  reload()
  expect((dialog().getByRole("textbox", { name: "報告に … を含む" }) as HTMLInputElement).value).toBe("変えた所")
  expect((dialog().getByRole("textbox", { name: "報告に … を含まない" }) as HTMLInputElement).value).toBe("")
  cleanup()
  reload("{")
  expect(dialog().queryByRole("textbox")).toBeNull()
  expect(draftOf('[{"kind":"within"}]')).toBeUndefined()
})

test("場面が全部 Off で条件も無ければ始められず、条件を足すと始められる", () => {
  const x = opened()
  for (const scene of TRIED_SCENES)
    x.perform("@matomezu/workflow:save", {
      project: x.project,
      change: { kind: "scene", scene, text: null, on: false, ...(scene === "review" ? { review: "never" } : {}) },
    })
  x.open()
  expect(dialog().getAllByText("Off なので対象外")).toHaveLength(TRIED_SCENES.length)
  expect(start().disabled).toBe(true)
  fireEvent.change(dialog().getByRole("combobox", { name: "合格の条件を足す" }), { target: { value: "within" } })
  expect(start().disabled).toBe(false)
  fireEvent.click(dialog().getByRole("button", { name: "この条件を消す" }))
  expect(start().disabled).toBe(true)
})

test("結果の行に、今の文か変える前の文かを出し、開くと AI が書いた文と、条件ごとの結果を見せる", () => {
  const x = opened()
  const conditions: Run["conditions"] = [
    { kind: "within", count: 2 },
    { kind: "includes", words: "できた" },
    { kind: "excludes", words: "たぶん" },
  ]
  x.write([
    result("now", "now-model", [run(20, { conditions })], { project: x.project, text: x.text() }),
    result("old", "old-model", [run(19)], { project: x.project, text: "before" }),
    result("else", "else-model", [run(19)], { project: "else" }),
  ])
  x.open()
  const rowOf = (model: string) => dialog().getByRole("button", { name: model }).closest("tr")?.textContent
  expect(rowOf("now-model")).toContain("今と同じ")
  expect(rowOf("now-model")).toContain("2 / 3")
  expect(rowOf("now-model")).toContain("86")
  expect(rowOf("old-model")).toContain("変える前")
  expect(dialog().queryByRole("button", { name: "else-model" })).toBeNull()
  fireEvent.click(dialog().getByRole("button", { name: "now-model" }))
  for (const text of ["何時からですか", "Notice: Room 2, 19:30", "3 字", "在った", "無かった"])
    expect(dialog().getByText(text)).toBeTruthy()
})
