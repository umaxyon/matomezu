// モデル試験のレコード: 用意（試験用プロジェクトとチケットを作って始める）・進みを順に記録する・片付け（プロジェクトを消し、結果を残す）
import { expect, test } from "bun:test"
import type { BulkStep } from "../../../web/src/plugin-api"
import { RESULT, RUNS_MAX, scoredOnly, type TrialResult } from "../../../web/src/plugins/model-trial/results"
import { cleanupSteps, prepareSteps } from "../../../web/src/plugins/model-trial/steps"
import { TRIAL, type Trial } from "../../../web/src/plugins/model-trial/trial"
import { newStore } from "../../support"

const STEP = "@matomezu/model-trial:trial-step"
const PROJECT = "@matomezu/taskboard:project"
const TICKET = "@matomezu/taskboard:ticket"
type Done = { ok: boolean; result?: Record<string, string> }
type Room = { id: string; work?: { id: string }; handoffTarget?: unknown }

function ready() {
  const store = newStore()
  const perform = store.actions.perform as unknown as (id: string, args: unknown, on?: { record: string }) => Done
  const bulk = (steps: readonly BulkStep[]) => store.actions.runBulk(steps)
  const idOf = (done: Done, name: string) => {
    if (!done.ok || !done.result) throw new Error(`refused: ${JSON.stringify(done)}`)
    return done.result[name] as string
  }
  const records = (kind: string) => store.state.getState().records[kind] ?? {}
  const table = <T>(kind: string) => Object.values(records(kind)) as T[]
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
  const workroom = idOf(
    perform("@matomezu/base:workroom-add", { name: "すずめ", bird: "@matomezu/base:bird-kind-inko" }),
    "workroom",
  )
  const accept = () => perform("@matomezu/base:participant-accept", { workroom }, { record: participant })
  const start = (model = "haiku", effort?: string) =>
    bulk(
      prepareSteps({
        workroom,
        start: { participant, model, ...(effort ? { effort } : {}) },
        projectName: "モデル試験",
        ticketName: "試験",
      }),
    )
  const trials = () => table<Trial>(TRIAL.id)
  const end = (args: Parameters<typeof cleanupSteps>[2] = { refusals: {} }) =>
    bulk(
      cleanupSteps(
        trials()[0] as Trial,
        { record: (kind, id) => records(kind)[id] ?? "none", find: kind => Object.values(records(kind)) },
        args,
      ),
    )
  return {
    perform,
    participant,
    workroom,
    accept,
    start,
    end,
    trials,
    table,
    idOf,
    results: () => table<TrialResult>(RESULT.id),
    room: () => records("@matomezu/base:workroom")[workroom] as Room,
  }
}

test("用意は、試験用プロジェクトとチケットを作って今の作業にし、同じ書き込みで試験を始める。版を除いたプログラムを持つ", () => {
  const { accept, start, trials, participant, table, room, workroom } = ready()
  // ワークルームに居ない参加者では、プロジェクトも作らない
  expect(start().ok).toBe(false)
  expect(table(PROJECT)).toEqual([])
  accept()
  expect(start("haiku", "medium").ok).toBe(true)
  const [project] = table<{ id: string; trial?: true }>(PROJECT)
  const [ticket] = table<{ id: string; project: string; assignees: string[] }>(TICKET)
  expect(project?.trial).toBe(true)
  expect(ticket).toMatchObject({ project: project?.id, assignees: [workroom] })
  expect(room().work?.id).toBe(ticket?.id as string)
  expect(trials()).toMatchObject([
    { participant, workroom, program: "Claude", model: "haiku", effort: "medium", project: project?.id, progress: {} },
  ])
  // 同じ参加者の試験は重ねない
  expect(start().ok).toBe(false)
  expect(table(PROJECT).length).toBe(1)
})

test("ほかの作業の途中か、引継ぎが残っているワークルームでは始めない", () => {
  const { accept, start, perform, table, room, workroom, idOf } = ready()
  accept()
  const project = idOf(perform("@matomezu/taskboard:project-add", { name: "P" }), "project")
  const lane = (table<{ workingLane: string }>(PROJECT)[0] as { workingLane: string }).workingLane
  const ticket = idOf(
    perform("@matomezu/taskboard:ticket-add", { project, name: "t", lane, assignees: [workroom] }),
    "ticket",
  )
  expect(start().ok).toBe(false)
  perform("@matomezu/taskboard:ticket-complete", {}, { record: ticket })
  expect(room().handoffTarget).toBeDefined()
  expect(start().ok).toBe(false)
  expect(table(PROJECT).length).toBe(1)
})

test("項目は順に頼み、頼んだ項目だけを催促・完了にできる", () => {
  const { accept, start, perform, trials } = ready()
  accept()
  start()
  const on = { record: trials()[0]?.id as string }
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

test("片付けると、試験用プロジェクトもチケットも試験も消え、引継ぎは残らない。結果だけが残る", () => {
  const { accept, start, end, trials, results, table, room, perform } = ready()
  accept()
  start()
  expect(end().ok).toBe(true)
  expect([trials(), table(PROJECT), table(TICKET)]).toEqual([[], [], []])
  expect(room().work).toBeUndefined()
  expect(room().handoffTarget).toBeUndefined()
  expect(results().length).toBe(1)
  // チケットが先に完了していても、利用者がプロジェクトを消していても片付けられる
  start()
  perform("@matomezu/taskboard:ticket-complete", {}, { record: trials()[0]?.ticket as string })
  expect(end().ok).toBe(true)
  start()
  const project = { record: trials()[0]?.project as string }
  perform("@matomezu/taskboard:project-close", {}, project)
  perform("@matomezu/taskboard:project-remove", {}, project)
  expect(end({ refusals: {}, interrupted: "stopped" }).ok).toBe(true)
  expect([trials(), table(PROJECT)]).toEqual([[], []])
})

test("結果は、プログラム・モデル・effort の組ごとに新しい回から残る。点を付けずに終えた回は残さず、前の版で残した物も除く", () => {
  const { accept, start, end, results } = ready()
  accept()
  const run = (model: string, effort: string | undefined, args: Parameters<typeof end>[0]) => {
    start(model, effort)
    return end(args)
  }
  expect(run("haiku", "low", { refusals: { desk: [{ operation: "read_folder", reason: "x" }] } }).ok).toBe(true)
  expect(run("haiku", undefined, { refusals: {} }).ok).toBe(true)
  expect(results().length).toBe(2)
  expect(run("haiku", "low", { refusals: {}, interrupted: "stopped" }).ok).toBe(true)
  const low = results().find(r => r.effort === "low") as TrialResult
  expect(low.runs.map(r => r.refusals.desk?.[0]?.reason)).toEqual(["x"])
  for (let n = 0; n < RUNS_MAX + 2; n++) run("haiku", "low", { refusals: {} })
  const kept = results().find(r => r.effort === "low") as TrialResult
  expect(kept.runs.length).toBe(RUNS_MAX)
  const [scored] = low.runs
  const cut = { ...scored, interrupted: "stopped" }
  expect(scoredOnly({ ...low, runs: [cut, scored, cut] })).toEqual(low)
  expect(RESULT.record.parse(scoredOnly({ ...low, runs: [cut] })).runs).toEqual([])
})

test("試験のチケットの作業には、催促を送らない。ほかの作業は止めない", () => {
  const { accept, start, trials } = ready()
  accept()
  start()
  const trial = trials()[0] as Trial
  const rules = (ticket: string) =>
    TRIAL.aiNudgeRules?.rulesFor(
      trial.workroom,
      { subject: TICKET, id: ticket },
      {
        record: () => "none",
        find: (_kind, where) => (where.some(c => "eq" in c && c.eq === trial.ticket) ? [trial] : []),
      },
    )
  expect(rules(trial.ticket)).toEqual({ merge: false, goOn: false, worktree: false })
  expect(rules("other")).toEqual({ merge: true, goOn: true, worktree: true })
})
