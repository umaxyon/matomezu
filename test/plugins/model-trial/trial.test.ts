// モデル試験のレコード: 始める（ワークルームに居る参加者だけ・重ねない）・進みを順に記録する・終えて結果を残す
import { expect, test } from "bun:test"
import {
  RESULT,
  RUNS_MAX,
  shownRunOf,
  TRIAL,
  type Trial,
  type TrialResult,
} from "../../../web/src/plugins/model-trial/trial"
import { newStore } from "../../support"

const START = "@matomezu/model-trial:trial-start"
const STEP = "@matomezu/model-trial:trial-step"
const END = "@matomezu/model-trial:trial-end"
type Done = { ok: boolean; result?: Record<string, string> }

function ready() {
  const store = newStore()
  const perform = store.actions.perform as unknown as (id: string, args: unknown, on?: { record: string }) => Done
  const idOf = (done: Done, name: string) => {
    if (!done.ok || !done.result) throw new Error(`refused: ${JSON.stringify(done)}`)
    return done.result[name] as string
  }
  const participant = idOf(
    perform("@matomezu/base:participant-request", {
      ai: "claude-code 2.1.332",
      model: "opus",
      env: "wsl",
      sessionName: "",
      link: "L1",
    }),
    "participant",
  )
  const accept = () => {
    const room = perform("@matomezu/base:workroom-add", { name: "すずめ", bird: "@matomezu/base:bird-kind-inko" })
    const accepted = perform(
      "@matomezu/base:participant-accept",
      { workroom: idOf(room, "workroom") },
      { record: participant },
    )
    if (!accepted.ok) throw new Error("not accepted")
  }
  const table = <T>(kind: string) => Object.values(store.state.getState().records[kind] ?? {}) as T[]
  return {
    perform,
    participant,
    accept,
    start: (model = "haiku", effort?: string) => perform(START, { participant, model, ...(effort ? { effort } : {}) }),
    trials: () => table<Trial>(TRIAL.id),
    results: () => table<TrialResult>(RESULT.id),
    idOf,
  }
}

test("ワークルームに居る参加者だけが始められ、同じ参加者の試験は重ねない。版を除いたプログラムを持つ", () => {
  const { accept, start, trials, participant } = ready()
  expect(start().ok).toBe(false)
  accept()
  expect(start("haiku", "medium").ok).toBe(true)
  expect(trials()).toMatchObject([{ participant, program: "Claude", model: "haiku", effort: "medium", progress: {} }])
  expect(start().ok).toBe(false)
})

test("項目は順に頼み、頼んだ項目だけを催促・完了にできる", () => {
  const { accept, start, perform, trials, idOf } = ready()
  accept()
  const on = { record: idOf(start(), "trial") }
  const step = (item: string, to: string) => perform(STEP, { item, step: to }, on).ok
  expect(step("message", "asked")).toBe(false)
  expect(step("desk", "done")).toBe(false)
  expect(step("desk", "asked")).toBe(true)
  expect(step("desk", "asked")).toBe(false)
  expect(step("desk", "nudged")).toBe(true)
  expect(step("desk", "nudged")).toBe(false)
  expect(step("desk", "done")).toBe(true)
  expect(step("desk", "done")).toBe(false)
  expect(step("message", "asked")).toBe(true)
  expect(trials()[0]?.progress.desk).toEqual({
    askedAt: expect.any(String),
    nudgedAt: expect.any(String),
    doneAt: expect.any(String),
  })
})

test("終えると試験のレコードが消え、プログラム・モデル・effort の組ごとに新しい回から残る", () => {
  const { accept, start, perform, trials, results, idOf } = ready()
  accept()
  const run = (model: string, effort: string | undefined, args: object) =>
    perform(END, { refusals: {}, ...args }, { record: idOf(start(model, effort), "trial") })
  expect(run("haiku", "low", { refusals: { desk: [{ operation: "read_folder", reason: "x" }] } }).ok).toBe(true)
  expect(trials()).toEqual([])
  expect(run("haiku", undefined, {}).ok).toBe(true)
  expect(results().length).toBe(2)
  expect(run("haiku", "low", { interrupted: "stopped" }).ok).toBe(true)
  const low = results().find(r => r.effort === "low") as TrialResult
  expect(low.runs.map(r => r.interrupted)).toEqual(["stopped", undefined])
  // 表に出すのは、点の付いた最後の回
  expect(shownRunOf(low).refusals.desk?.[0]?.reason).toBe("x")
  for (let n = 0; n < RUNS_MAX + 2; n++) run("haiku", "low", { interrupted: "stopped" })
  const kept = results().find(r => r.effort === "low") as TrialResult
  expect(kept.runs.length).toBe(RUNS_MAX)
  expect(shownRunOf(kept)).toEqual(kept.runs[0] as TrialResult["runs"][number])
})
