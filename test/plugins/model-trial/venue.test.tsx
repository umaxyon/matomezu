// 試験会場: 結果の表の並び、開始の確認から試験を始めてやめるまで、始められない AI、入り口（ヘルプセンターの一覧の行）
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { TRIAL_ITEMS } from "../../../web/src/plugins/model-trial/items"
import { RESULT, type TrialResult } from "../../../web/src/plugins/model-trial/results"
import { TRIAL, type Trial, type TrialRun } from "../../../web/src/plugins/model-trial/trial"
import { type Candidate, candidatesOf, NOBODY, resultRowsOf } from "../../../web/src/plugins/model-trial/venue"
import { TRIAL_VENUE_DIALOG } from "../../../web/src/plugins/model-trial/venue-dialog"
import { renderScreen } from "../../screen"

afterEach(cleanup)

const AT = "2026-12-20T01:00:00.000Z"
// done 個目までの項目ができた回（次の項目は、頼んだまま）
const run = (done: number, more: Partial<TrialRun> = {}): TrialRun => ({
  startedAt: AT,
  endedAt: AT,
  progress: Object.fromEntries(
    TRIAL_ITEMS.slice(0, done + 1).map((item, i) => [item, { askedAt: AT, ...(i < done ? { doneAt: AT } : {}) }]),
  ),
  refusals: {},
  ...more,
})
const result = (id: string, model: string, runs: TrialRun[], effort?: string): TrialResult => ({
  id,
  program: "Claude",
  model,
  ...(effort === undefined ? {} : { effort }),
  runs,
})

test("結果の表は、選んでいる AI・ほかの参加している AI・ほかの順に並べ、ほかは点の高い順に並べる。回の無い結果は出さない", () => {
  const ai = (participant: string, model: string) =>
    ({ participant, program: "Claude", model, effort: "low" }) as Candidate
  const chosen = ai("p1", "small")
  const rows = resultRowsOf(
    [
      result("empty", "empty", []),
      result("half", "half", [run(3)]),
      result("full", "full", [run(7)]),
      result("other", "other", [run(1)], "low"),
      result("mine", "small", [run(0)], "low"),
      result("mine-high", "small", [run(5)], "high"),
    ],
    [ai("p2", "other"), chosen],
    chosen,
  )
  expect(rows.map(r => r.result.id)).toEqual(["mine", "other", "full", "mine-high", "half"])
  expect(rows.map(r => r.present)).toEqual([true, true, false, false, false])
  expect(candidatesOf([])).toEqual([])
  expect(resultRowsOf([], [], NOBODY)).toEqual([])
})

type Done = { ok: boolean; result?: Record<string, string> }

function joined() {
  const store = renderScreen()
  const perform = store.actions.perform as unknown as (id: string, args: unknown, on?: { record: string }) => Done
  const base = (id: string) => `@matomezu/base:${id}`
  let participant = ""
  let workroom = ""
  act(() => {
    participant = perform(base("participant-request"), {
      ai: "claude-code 2.1",
      model: "haiku",
      env: "wsl",
      sessionName: "",
      link: "L",
    }).result?.participant as string
    workroom = perform(base("workroom-add"), { name: "すずめ", bird: base("bird-kind-inko") }).result
      ?.workroom as string
    perform(base("participant-accept"), { workroom }, { record: participant })
  })
  const rows = <T,>(kind: string) => Object.values(store.state.getState().records[kind] ?? {}) as T[]
  const write = (records: TrialResult[]) =>
    act(() => {
      const state = store.state as unknown as { setState(f: (s: { records: object }) => object): void }
      state.setState(s => ({
        records: { ...s.records, [RESULT.id]: Object.fromEntries(records.map(r => [r.id, r])) },
      }))
    })
  return {
    store,
    participant,
    workroom,
    perform: (id: string, args: unknown, on?: { record: string }) => {
      let done: Done = { ok: false }
      act(() => {
        done = perform(id, args, on)
      })
      return done
    },
    write,
    trials: () => rows<Trial>(TRIAL.id),
    results: () => rows<TrialResult>(RESULT.id),
    open: () => act(() => store.actions.openDialog("s1", TRIAL_VENUE_DIALOG.id)),
  }
}
const venue = () => within(screen.getByRole("dialog", { name: "試験会場" }))

test("［開始する］で試験を始め、進みを見せ、［試験をやめる］で終える。やめた試験は結果に残さず、訳も出さない", () => {
  const x = joined()
  x.open()
  expect(venue().getByText("まだ試したモデルはありません")).toBeTruthy()
  fireEvent.click(venue().getByRole("button", { name: "開始する" }))
  expect(x.trials().map(t => [t.participant, t.program, t.model])).toEqual([[x.participant, "Claude", "haiku"]])
  const rows = within(venue().getByRole("list", { name: "試験の進み" })).getAllByRole("listitem")
  expect(rows.map(r => within(r).getByRole("img").getAttribute("aria-label"))).toEqual([
    "進み中",
    ...TRIAL_ITEMS.slice(1).map(() => "まだ"),
  ])
  expect(venue().queryByText("これまでの結果")).toBeNull()
  fireEvent.click(venue().getByRole("button", { name: "試験をやめる" }))
  expect(x.trials()).toEqual([])
  expect(x.results()).toEqual([])
  expect(venue().getByText("まだ試したモデルはありません")).toBeTruthy()
  expect(venue().queryByRole("alert")).toBeNull()
})

test("行を押すと、断られた理由とほかの回を開き、もう 1 度押すと閉じる", () => {
  const x = joined()
  x.write([
    result("r", "haiku", [
      run(7, { refusals: { question: [{ operation: "question-ask", reason: "bad-args", detail: "two options" }] } }),
      run(1, { startedAt: "2026-12-19T01:00:00.000Z" }),
    ]),
  ])
  x.open()
  expect(venue().getByText("95")).toBeTruthy()
  fireEvent.click(venue().getByRole("button", { name: "haiku" }))
  expect(venue().getByText("two options")).toBeTruthy()
  expect(venue().getByText("ほかの回")).toBeTruthy()
  fireEvent.click(venue().getByRole("button", { name: "haiku" }))
  expect(venue().queryByText("two options")).toBeNull()
})

test("作業の途中の AI では始められず、参加している AI が居なければ、参加のさせ方を出す", () => {
  const x = joined()
  const project = x.perform("@matomezu/taskboard:project-add", { name: "はじめ" }).result as unknown as {
    project: string
    lanes: { id: string }[]
  }
  x.perform("@matomezu/taskboard:ticket-add", {
    name: "仕事",
    project: project.project,
    lane: project.lanes[1]?.id,
    assignees: [x.workroom],
  })
  x.open()
  expect(venue().getByText("この AI は作業の途中です。作業が無いときに始めてください。")).toBeTruthy()
  expect(venue().queryByRole("button", { name: "開始する" })).toBeNull()
  fireEvent.click(venue().getByRole("button", { name: "閉じる" }))
  expect(screen.queryByRole("dialog", { name: "試験会場" })).toBeNull()
  cleanup()
  const store = renderScreen()
  act(() => store.actions.openDialog("s1", TRIAL_VENUE_DIALOG.id))
  expect(venue().getByText("参加している AI がいません")).toBeTruthy()
})

test("開始の確認には［開始する］だけを出し、試験中と、AI が居ないときの［閉じる］は、ダイアログを閉じる", () => {
  const closes = () => {
    fireEvent.click(venue().getByRole("button", { name: "閉じる" }))
    expect(screen.queryByRole("dialog", { name: "試験会場" })).toBeNull()
  }
  const x = joined()
  x.open()
  expect(
    venue()
      .getAllByRole("button")
      .map(b => b.textContent),
  ).toEqual(["開始する"])
  fireEvent.click(venue().getByRole("button", { name: "開始する" }))
  closes()
  expect(x.trials()).toHaveLength(1)
  cleanup()
  const store = renderScreen()
  act(() => store.actions.openDialog("s1", TRIAL_VENUE_DIALOG.id))
  closes()
})

test("ヘルプセンターの一覧の先頭に、試験会場の行を出す。試験済みなら点を添える", () => {
  const x = joined()
  x.write([result("r", "haiku", [run(7)])])
  act(() => x.store.actions.openDialog("s1", "@matomezu/base:usage-tours"))
  const rows = within(screen.getByRole("dialog", { name: "matomezu ヘルプセンター" })).getAllByRole("listitem")
  expect(rows[0]?.textContent).toContain("モデル試験")
  expect(rows[0]?.textContent).toContain("確認済み✅ 100 点")
  fireEvent.click(within(rows[0] as HTMLElement).getByRole("button", { name: "試験会場" }))
  expect(venue().getByText("試験を開始してよいですか？")).toBeTruthy()
})
