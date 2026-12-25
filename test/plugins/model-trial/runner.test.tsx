// 試験を進めるウィジェット: 始めた窓は試験を名乗って項目を頼む。ほかの窓は、どの窓も名乗らないまま時間が過ぎた試験を、中断にして片付ける
import { afterEach, expect, jest, test } from "bun:test"
import { act, cleanup, render, screen } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { NO_EFFORT } from "../../../web/src/plugins/base"
import { scoreOf } from "../../../web/src/plugins/model-trial/grade"
import { useStartTrial } from "../../../web/src/plugins/model-trial/hooks"
import { ALLOW, ARRIVED, type ArrivedTrial } from "../../../web/src/plugins/model-trial/request"
import { RESULT, type TrialResult } from "../../../web/src/plugins/model-trial/results"
import { prepareSteps } from "../../../web/src/plugins/model-trial/steps"
import { UnscoredTrials } from "../../../web/src/plugins/model-trial/TrialParts"
import { TrialRunner } from "../../../web/src/plugins/model-trial/TrialRunner"
import { PROJECT, TRIAL, type Trial } from "../../../web/src/plugins/model-trial/trial"
import type { Candidate } from "../../../web/src/plugins/model-trial/venue"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
import type { ParticipantLive } from "../../../web/src/store/state"
import { MatomezuProvider } from "../../../web/src/ui/store-context"

afterEach(() => {
  cleanup()
  jest.useRealTimers()
})

type Done = { ok: boolean; result?: Record<string, string> }

function ready() {
  jest.useFakeTimers()
  const store = createMatomezu({ controlCenter: BUILTIN_CONTROL_CENTER, lang: "ja", plugins: BUILTIN_UI, books: [] })
  const perform = store.actions.perform as unknown as (id: string, args: unknown, on?: { record: string }) => Done
  const base = (id: string) => `@matomezu/base:${id}`
  // AI を name のワークルームに参加させ、その AI の試験の用意に渡す物を返す
  const join = (name: string, model: string): Parameters<typeof prepareSteps>[0] => {
    const participant = perform(base("participant-request"), {
      ai: "claude-code 2.1",
      model,
      env: "wsl",
      sessionName: "",
      link: name,
    }).result?.participant as string
    const workroom = perform(base("workroom-add"), { name, bird: base("bird-kind-inko") }).result?.workroom as string
    perform(base("participant-accept"), { workroom }, { record: participant })
    return { workroom, start: { participant, model }, projectName: "モデル試験", ticketName: "試験" }
  }
  const given = join("すずめ", "haiku")
  let begin: ReturnType<typeof useStartTrial> | undefined
  const start = (one: typeof given) =>
    act(() => {
      const { participant, model } = one.start
      begin?.({ participant, model, program: "", effort: NO_EFFORT, room: { id: one.workroom } } as Candidate)
    })
  const draw = (...starts: (typeof given)[]) => {
    function Starter() {
      begin = useStartTrial()
      return null
    }
    render(
      <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
        <Starter />
        <TrialRunner />
        <UnscoredTrials project={undefined} />
      </MatomezuProvider>,
    )
    starts.forEach(start)
  }
  const rows = <T,>(kind: string) => Object.values(store.state.getState().records[kind] ?? {}) as T[]
  const writable = store.state as unknown as { setState(change: { tendedRecords: readonly string[] }): void }
  const live = store.state as unknown as {
    setState(change: { participantLive: Record<string, ParticipantLive> }): void
  }
  return {
    store,
    join,
    draw,
    tended: (tendedRecords: readonly string[]) => act(() => writable.setState({ tendedRecords })),
    given,
    begin: start,
    // AI のフックが、会話の量を知らせる
    used: (used: number) =>
      act(() =>
        live.setState({
          participantLive: { [given.start.participant]: { contextUse: { used, aiScale: 200_000 } } as ParticipantLive },
        }),
      ),
    put: <R extends { id: string }>(kind: string, record: R) =>
      act(() => {
        const state = store.state as unknown as { setState(change: { records: object }): void }
        const { records } = store.state.getState()
        state.setState({ records: { ...records, [kind]: { ...records[kind], [record.id]: record } } })
      }),
    arrived: () => rows<ArrivedTrial>(ARRIVED.id)[0],
    projects: () => rows<{ id: string }>(PROJECT),
    trials: () => rows<Trial>(TRIAL.id),
    results: () => rows<TrialResult>(RESULT.id),
    pass: (ms: number) => act(() => void jest.advanceTimersByTime(ms)),
  }
}

test("始めた窓は、試験を名乗って最初の項目を頼み、催促し、答えの無い試験を片付けて終える", () => {
  const x = ready()
  x.draw(x.given)
  const id = x.trials()[0]?.id as string
  expect(Object.values(x.store.state.getState().tending)).toEqual([[id]])
  x.pass(1500)
  expect(Object.keys(x.trials()[0]?.progress ?? {})).toEqual(["desk"])
  x.pass(92_000)
  expect(x.trials()[0]?.progress.desk?.nudgedAt).toBeDefined()
  x.pass(95_000)
  expect(x.trials()).toEqual([])
  expect(x.results()).toEqual([])
  expect(Object.values(x.store.state.getState().tending)).toEqual([])
  expect(screen.getByRole("alert").textContent).toMatch(
    /^すずめ: 点が付かずに終わりましたAI が止まったか、答えませんでした/,
  )
  // 次に試験を始めたら、訳を消す
  x.begin(x.given)
  expect(x.trials().length).toBe(1)
  expect(screen.queryByRole("alert")).toBeNull()
})

test("matomezu を 1 度も呼ばなくても、会話の量が変わっていれば、AI が使えなかったとして 0 点を残す", () => {
  const x = ready()
  x.used(1000)
  x.draw(x.given)
  x.pass(1500)
  x.used(1500)
  for (let n = 0; n < 5; n++) x.pass(92_000)
  expect(x.trials()).toEqual([])
  expect(x.results().map(r => r.runs.map(scoreOf))).toEqual([[0]])
  expect(screen.queryByRole("alert")).toBeNull()
})

test("ほかの窓は、進める窓が居る間は触らず、居なくなって時間が過ぎたら片付ける", () => {
  const x = ready()
  act(() => void x.store.actions.runBulk(prepareSteps(x.given)))
  const id = x.trials()[0]?.id as string
  x.tended([id])
  x.draw()
  x.pass(60_000)
  expect(x.trials()[0]?.progress).toEqual({})
  x.tended([])
  x.pass(10_000)
  expect(x.trials().length).toBe(1)
  x.pass(12_000)
  expect(x.trials()).toEqual([])
  expect(x.results()).toEqual([])
})

test("同じ窓で 2 つの試験を始めたら、どちらも進める", () => {
  const x = ready()
  x.draw(x.given, x.join("めじろ", "sonnet"))
  x.pass(1500)
  expect(x.trials().map(t => Object.keys(t.progress))).toEqual([["desk"], ["desk"]])
  x.pass(30_000)
  expect(x.trials().length).toBe(2)
  expect(x.results()).toEqual([])
})

test("どの試験からも指されずに残った試験用プロジェクトは、窓が片付ける", () => {
  const x = ready()
  act(() => void x.store.actions.runBulk(prepareSteps(x.given)))
  const [trial] = x.trials()
  act(
    () =>
      void x.store.actions.runBulk([
        {
          action: "@matomezu/model-trial:trial-end",
          args: { refusals: {}, interrupted: "environment" },
          on: { record: trial?.id as string },
          fill: [],
        },
      ]),
  )
  expect(x.trials()).toEqual([])
  expect(x.projects().length).toBe(1)
  x.draw()
  x.pass(22_000)
  expect(x.projects()).toEqual([])
})

test("許しているホストから届いた試験は、窓が始めて進め、許しが無ければ始めずに返す", () => {
  const arrived: ArrivedTrial = {
    id: "arrived",
    pairedHost: "mac",
    hostId: "a".repeat(64),
    request: "r",
    envelope: "e",
    asker: "sub6",
    target: "すずめ",
    arrivedAt: new Date().toISOString(),
    state: { kind: "waiting" },
  }
  const paired = {
    id: "mac",
    hostId: arrived.hostId,
    name: "mac",
    userName: "masa",
    addr: "",
    pairedAt: arrived.arrivedAt,
    lastConnectedAt: arrived.arrivedAt,
    requests: "ask-user",
    listed: "listed",
    rallyLimit: 5,
    receiverPayloads: "accepted",
  }
  const come = (allowed: boolean) => {
    const x = ready()
    x.put("@matomezu/network:paired-host", paired)
    if (allowed) x.put(ALLOW.id, { id: "mac", allowedAt: arrived.arrivedAt })
    x.put(ARRIVED.id, { ...arrived, arrivedAt: new Date().toISOString() })
    x.draw()
    for (let n = 0; n < 5; n++) x.pass(1_000)
    return x
  }
  const allowed = come(true)
  expect(allowed.trials()).toMatchObject([{ origin: { kind: "arrived", id: "arrived" } }])
  expect(Object.keys(allowed.trials()[0]?.progress ?? {})).toEqual(["desk"])
  expect(allowed.arrived()?.state.kind).toBe("on-trial")
  cleanup()
  const refused = come(false)
  expect(refused.trials()).toEqual([])
  expect(refused.arrived()?.state).toMatchObject({
    kind: "returning",
    returned: { kind: "not-started", why: "not-allowed" },
  })
})
