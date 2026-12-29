// 試験会場: 結果の表の並び、開始の確認から試験を始めてやめるまで、始められない AI、試験の許し（ホストの名前は、並びのダイアログにだけ出す）、入り口（ヘルプセンターの一覧の行）
import { afterEach, expect, test } from "bun:test"
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react"
import { TRIAL_ITEMS } from "../../../web/src/plugins/model-trial/items"
import { ALLOW, ARRIVED, type ArrivedTrial } from "../../../web/src/plugins/model-trial/request"
import { RESULT, type TrialResult, WORKFLOW_RESULT } from "../../../web/src/plugins/model-trial/results"
import { RUNNING } from "../../../web/src/plugins/model-trial/running"
import { TRIAL, type Trial, type TrialRun } from "../../../web/src/plugins/model-trial/trial"
import { type Candidate, candidatesOf, NOBODY, resultRowsOf } from "../../../web/src/plugins/model-trial/venue"
import { TRIAL_ALLOW_DIALOG, TRIAL_VENUE_DIALOG } from "../../../web/src/plugins/model-trial/venue-dialog"
import { WINDOW_PLACE } from "../../../web/src/store/plugin-state"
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
  const put = (kind: string, records: readonly { id: string }[]) =>
    act(() => {
      const state = store.state as unknown as { setState(f: (s: { records: object }) => object): void }
      state.setState(s => ({
        records: { ...s.records, [kind]: Object.fromEntries(records.map(r => [r.id, r])) },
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
    put,
    write: (records: TrialResult[]) => put(RESULT.id, records),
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

// ペアリングしたホストのレコード
const pairedHost = (id: string, name: string, key: string) => ({
  id,
  hostId: key.repeat(64),
  name,
  userName: "taro",
  addr: "",
  pairedAt: AT,
  lastConnectedAt: AT,
  requests: "ask-user",
  listed: "listed",
  rallyLimit: 5,
  receiverPayloads: "accepted",
})

test("許すかの確かめを開いている間にホストがペアリングから消えたら、ホストの並びへ戻る", () => {
  const x = joined()
  x.put("@matomezu/network:paired-host", [pairedHost("h1", "desk", "a"), pairedHost("h2", "note", "b")])
  act(() => x.store.actions.openDialog("s1", TRIAL_ALLOW_DIALOG.id, { pairedHost: "h2" }))
  expect(screen.getByRole("dialog").textContent).toContain("note")
  x.put("@matomezu/network:paired-host", [pairedHost("h1", "desk", "a")])
  const rows = within(screen.getByRole("dialog", { name: "試験の許し" })).getAllByRole("listitem")
  expect(rows.map(r => r.textContent?.includes("desk"))).toEqual([true])
})

test("試験会場にはペアリングしたホストの名前を出さず、許している数だけ出す。名前と、頼まれた試験の印は、試験の許しのダイアログに出す", () => {
  const x = joined()
  x.open()
  expect(venue().queryByText("ペアリングしたホストからの試験")).toBeNull()
  x.put("@matomezu/network:paired-host", [pairedHost("h1", "desk", "a"), pairedHost("h2", "note", "b")])
  const named = () => screen.getByRole("dialog").textContent?.match(/desk|note|taro/g) ?? []
  expect(venue().getByText("許していません")).toBeTruthy()
  // ペアリングを解いたホストの許しが残っていても、数えない
  x.put(ALLOW.id, [{ id: "h1", allowedAt: AT } as { id: string }, { id: "gone", allowedAt: AT } as { id: string }])
  expect(venue().getByText("許しているホスト: 1")).toBeTruthy()
  expect(named()).toEqual([])

  fireEvent.click(venue().getByRole("button", { name: "開始する" }))
  const arrived: ArrivedTrial = {
    id: "arrived",
    pairedHost: "h1",
    hostId: "a".repeat(64),
    request: "r",
    envelope: "e",
    asker: "sub6",
    target: "すずめ",
    arrivedAt: AT,
    state: { kind: "on-trial", trial: x.trials()[0]?.id ?? "" },
  }
  x.put(ARRIVED.id, [arrived])
  x.put(
    TRIAL.id,
    x.trials().map(t => ({ ...t, origin: { kind: "arrived", id: "arrived" } })),
  )
  expect(venue().getByText("ペアリングしたホストの sub6 の頼みで、相手の利用者が始めました")).toBeTruthy()
  expect(named()).toEqual([])

  fireEvent.click(venue().getByRole("button", { name: "試験の許し…" }))
  const rows = within(screen.getByRole("dialog", { name: "試験の許し" })).getAllByRole("listitem")
  expect(rows.map(r => [/desk|note/.exec(r.textContent ?? "")?.[0], r.textContent?.includes("試験中")])).toEqual([
    ["desk", true],
    ["note", false],
  ])
  // 確かめをやめるとホストの並びへ、並びを閉じると試験会場へ戻る
  fireEvent.click(within(rows[1] as HTMLElement).getByRole("button", { name: "許す…" }))
  fireEvent.click(screen.getByRole("button", { name: "キャンセル" }))
  fireEvent.click(within(screen.getByRole("dialog", { name: "試験の許し" })).getByRole("button", { name: "閉じる" }))
  expect(venue().getByText("許しているホスト: 1")).toBeTruthy()
})

const WORKFLOW_STEPS = { nudges: [], sheets: [] }
const FINISHED = {
  asked: { at: AT, question: "何時からですか" },
  finished: { at: AT, requested: true, report: "できた", notice: "Notice: Room 2, 19:30" },
}
// ワークフローの試験を受けている AI と、開いた試験会場
function onWorkflowTrial(more: Partial<Trial> = {}) {
  const x = joined()
  const project = x.perform("@matomezu/taskboard:project-add", { name: "読書会" }).result?.project ?? ""
  const workflow = {
    project,
    text: "t",
    scenes: ["receive", "ask", "answer"] as const,
    conditions: [{ kind: "within" as const, count: 200 }],
  }
  const trial = {
    id: "trial",
    participant: x.participant,
    workroom: x.workroom,
    project: "copied",
    ticket: "ticket",
    program: "Claude",
    model: "haiku",
    startedAt: AT,
    earlierSheets: [],
    progress: {},
    workflow: { ...workflow, scenes: [...workflow.scenes], steps: WORKFLOW_STEPS },
    ...more,
  }
  x.put(TRIAL.id, [trial as { id: string }])
  x.open()
  return { ...x, project, trial }
}
const WHO = { program: "Claude", model: "haiku" }
// 全部の場面ができた回
const endedRun = ({ workflow }: ReturnType<typeof onWorkflowTrial>["trial"]) => ({
  startedAt: AT,
  endedAt: AT,
  scenes: workflow.scenes,
  conditions: workflow.conditions,
  steps: { ...WORKFLOW_STEPS, ...FINISHED },
  received: "before" as const,
})
const signsIn = (list: string) =>
  within(venue().getByRole("list", { name: list }))
    .getAllByRole("img")
    .map(sign => sign.getAttribute("aria-label"))

test("ワークフローの試験中は、場面と条件の進みと、どのプロジェクトの文かを出す。終わると、点の枠からその場で結果を開く", () => {
  const x = onWorkflowTrial()
  expect(signsIn("試験の進み")).toEqual(["進み中", "まだ", "まだ", "試していない"])
  expect(signsIn("合格の条件")).toEqual(["まだ"])
  expect(venue().getByText("プロジェクト「読書会」のワークフロー")).toBeTruthy()
  expect(venue().getByText("報告が 200 字以内")).toBeTruthy()
  expect(venue().queryByText("これまでの結果")).toBeNull()

  const { project, text } = x.trial.workflow
  act(() => {
    x.put(WORKFLOW_RESULT.id, [{ id: "r", project, text, ...WHO, runs: [endedRun(x.trial)] } as { id: string }])
    x.put(TRIAL.id, [])
  })
  expect(venue().getByText("ワークフローの試験が終わりました: 100 点")).toBeTruthy()
  expect(venue().getByText("これまでの結果")).toBeTruthy()
  expect(venue().queryByText("Notice: Room 2, 19:30")).toBeNull()
  fireEvent.click(venue().getByRole("button", { name: "結果を見る" }))
  expect(venue().getByText("Notice: Room 2, 19:30")).toBeTruthy()
  fireEvent.click(venue().getByRole("button", { name: "結果を閉じる" }))
  expect(venue().queryByText("Notice: Room 2, 19:30")).toBeNull()
})

test("催促したワークフローの試験は、進み中の場面にだけ催促を出す。質問のあとは、前の催促を出さない", () => {
  const x = onWorkflowTrial()
  const nudged = (steps: object) => {
    const workflow = { ...x.trial.workflow, steps: { ...WORKFLOW_STEPS, ...steps } }
    x.put(TRIAL.id, [{ ...x.trial, workflow } as { id: string }])
  }
  const nudges = [{ at: "2026-12-20T01:01:00.000Z" }]
  nudged({ nudges })
  expect(venue().getByText("催促しました。答えを待っています").closest("li")?.textContent).toContain("受領")
  nudged({ nudges, asked: { at: "2026-12-20T01:02:00.000Z", question: "何時から" } })
  expect(venue().queryByText("催促しました。答えを待っています")).toBeNull()
})

test("届いたワークフローの試験は、プロジェクトの名前を出さず、終わると、結果を頼んだホストに返すことだけを出す", () => {
  const x = onWorkflowTrial({ origin: { kind: "arrived", id: "a" } })
  expect(venue().getByText("ワークフローの試験")).toBeTruthy()
  expect(venue().queryByText("プロジェクト「読書会」のワークフロー")).toBeNull()
  const at = { since: AT, sentAt: AT, failed: false }
  const returned = { kind: "workflow" as const, ...WHO, run: endedRun(x.trial) }
  const arrived: ArrivedTrial = {
    id: "a",
    pairedHost: "h1",
    hostId: "a".repeat(64),
    request: "r",
    envelope: "e",
    asker: "sub6",
    target: "すずめ",
    arrivedAt: AT,
    state: { kind: "returning", returned, ...at },
  }
  act(() => {
    x.put(ARRIVED.id, [arrived])
    x.put(TRIAL.id, [])
  })
  expect(venue().getByText("結果は、頼んだホストに返します")).toBeTruthy()
  expect(venue().queryByRole("button", { name: "結果を見る" })).toBeNull()
})

test("点が付かずに終わったワークフローの試験の訳を、プロジェクトの名前を添えて試験会場にも出す", () => {
  const x = onWorkflowTrial()
  const unscored = { trial: "trial", name: "すずめ", project: x.project, interrupted: "participant-left" as const }
  act(() => {
    x.store.setPluginState(RUNNING.id, WINDOW_PLACE, { trials: [], unscored: [unscored] })
    x.put(TRIAL.id, [])
  })
  expect(venue().getByRole("alert").textContent).toContain(
    "すずめ: 点が付かずに終わりました（プロジェクト「読書会」のワークフロー）",
  )
  expect(venue().queryByText(/ワークフローの試験が終わりました/)).toBeNull()
})
