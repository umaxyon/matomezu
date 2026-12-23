// 試験を進めるウィジェット: 始めた窓は試験を名乗って項目を頼む。ほかの窓は、どの窓も名乗らないまま時間が過ぎた試験を、中断にして片付ける
import { afterEach, expect, jest, test } from "bun:test"
import { act, cleanup, render } from "@testing-library/react"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { prepareSteps } from "../../../web/src/plugins/model-trial/steps"
import { TrialRunner, useStartTrial } from "../../../web/src/plugins/model-trial/TrialRunner"
import { PROJECT, RESULT, TRIAL, type Trial, type TrialResult } from "../../../web/src/plugins/model-trial/trial"
import { BUILTIN_UI, DEFAULT_LAYOUT } from "../../../web/src/plugins/ui"
import { createMatomezu } from "../../../web/src/store/create"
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
  const draw = (...starts: (typeof given)[]) => {
    let begin: ReturnType<typeof useStartTrial> | undefined
    function Starter() {
      begin = useStartTrial()
      return null
    }
    render(
      <MatomezuProvider instance={store} layout={DEFAULT_LAYOUT}>
        <Starter />
        <TrialRunner />
      </MatomezuProvider>,
    )
    for (const start of starts) act(() => void begin?.(start))
  }
  const rows = <T,>(kind: string) => Object.values(store.state.getState().records[kind] ?? {}) as T[]
  const writable = store.state as unknown as { setState(change: { tendedRecords: readonly string[] }): void }
  return {
    store,
    join,
    draw,
    tended: (tendedRecords: readonly string[]) => act(() => writable.setState({ tendedRecords })),
    given,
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
  expect(x.results()[0]?.runs[0]?.interrupted).toBe("environment")
  expect(Object.values(x.store.state.getState().tending)).toEqual([])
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
  expect(x.results()[0]?.runs[0]?.interrupted).toBe("window-closed")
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
