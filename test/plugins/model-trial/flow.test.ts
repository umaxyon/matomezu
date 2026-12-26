// 試験を最初から最後まで: 試験を進める窓の手（nextMove と手順）と、頼まれた事をする AI のアクションを、同じ世界に交互に行う
import { expect, test } from "bun:test"
import { type Actor, USER } from "../../../web/src/core/actor"
import { performBulk } from "../../../web/src/core/bulk"
import { backyardIdOf } from "../../../web/src/core/folders"
import type { World } from "../../../web/src/core/perform-world"
import { recordAnnotationsIn } from "../../../web/src/core/record-annotation"
import { REMOVED, withCounters, withRecords } from "../../../web/src/core/records"
import { type BulkStep, NO_ON, NOT_RECORDED, type RecordedCall } from "../../../web/src/plugin-api"
import { BUILTIN_CONTROL_CENTER } from "../../../web/src/plugins"
import { markOf, refusalsOf, scoreOf, verdictOf } from "../../../web/src/plugins/model-trial/grade"
import { TRIAL_ITEMS } from "../../../web/src/plugins/model-trial/items"
import { type NextMove, nextMove, openSheetsOf, type TrialSight } from "../../../web/src/plugins/model-trial/next-move"
import {
  RESULT,
  type TrialResult,
  WORKFLOW_RESULT,
  type WorkflowResult,
} from "../../../web/src/plugins/model-trial/results"
import {
  answerSteps,
  cleanupSteps,
  moveSteps,
  prepareSteps,
  reportSteps,
  roomRecordsOf,
  urgeSteps,
  workflowAnswerSteps,
} from "../../../web/src/plugins/model-trial/steps"
import { logMarkOf } from "../../../web/src/plugins/model-trial/tasks"
import { TICKET, TRIAL, type Trial } from "../../../web/src/plugins/model-trial/trial"
import {
  type Condition,
  conditionResultOf,
  receivedOf,
  sceneMarkOf,
  TRIED_SCENES,
  workflowScoreOf,
} from "../../../web/src/plugins/model-trial/workflow-part"
import { ai } from "../../project-world"
import { CORE_CATALOG, libraryWith } from "../../support"
import { triedIn } from "./tried"

type Payload = { to: { workroom?: string; participant?: string }; text: string; replyReceiver?: unknown }
type Step = Omit<BulkStep, "fill" | "on"> & Partial<Pick<BulkStep, "fill" | "on">>
const B = (id: string) => `@matomezu/base:${id}`
const REPLY = "@matomezu/model-trial:trial-reply"

function withRows<T>(rows: Record<string, T>, changes: Record<string, unknown> | undefined) {
  const next = { ...rows, ...(changes as Record<string, T> | undefined) }
  return Object.fromEntries(Object.entries(next).filter(([, row]) => (row as unknown) !== REMOVED)) as Record<string, T>
}

const WORKFLOW = "@matomezu/workflow:workflow"

// 試験を始めた世界。tried を渡すと、元のプロジェクトのワークフローを changes のとおりに直し、その文の試験を始める
function trialWorld(tried?: { changes?: readonly object[]; conditions?: Condition[] }) {
  const library = libraryWith([])
  const yards = ["@matomezu/taskboard:project-info", B("admin-book"), B("tickets-history")].map(b => [
    backyardIdOf(b),
    { folderRole: "backyard" as const, id: backyardIdOf(b), backyard: b, lineup: [] },
  ])
  let w: World = {
    pages: library.pages,
    folders: { ...library.folders, ...Object.fromEntries(yards) },
    settings: {},
    annotations: {},
    records: {},
    counters: {},
  }
  let notes: Record<string, Record<string, readonly { id: string; props: unknown }[]>> = {}
  let ids = 0
  let clock = Date.parse("2026-12-23T00:00:00.000Z")
  let calls: RecordedCall[] = []
  let heardAt = clock // AI の最後の呼び出しが届いた時点
  const none = {
    read: NOT_RECORDED,
    actions: [],
    reason: NOT_RECORDED,
    detail: NOT_RECORDED,
    at: NOT_RECORDED,
  } as const
  const sent: Payload[] = []
  // steps を 1 つのバルクで行い、結果を世界に重ねる（received は、レシーバーに届いた 1 通）
  const run = (actor: Actor, steps: readonly Step[], received?: object) => {
    clock += 1000
    const now = new Date(clock).toISOString()
    const done = performBulk(
      { ...w, recordAnnotations: recordAnnotationsIn(notes as never) },
      steps.map(({ on, ...s }) => ({
        ...s,
        ...(on === undefined || on === NO_ON ? {} : { on }),
        newId: () => `id${String(++ids).padStart(6, "0")}`,
        now,
        today: now.slice(0, 10),
      })) as Parameters<typeof performBulk>[1],
      {
        catalog: CORE_CATALOG,
        controlCenter: BUILTIN_CONTROL_CENTER as never,
        lang: "ja",
        actor,
        ...(received ? { received: received as never } : {}),
      },
    )
    if (!done.ok)
      return { ok: false as const, detail: JSON.stringify(done), results: [] as unknown[], reason: done.reason }
    w = {
      ...w,
      pages: withRows(w.pages, done.changes?.pages),
      folders: withRows(w.folders, done.changes?.folders),
      ...(done.records ? { records: withRecords(w.records, done.records) } : {}),
      counters: withCounters(w.counters, done.counters),
    }
    for (const r of done.recordAnnotations ?? [])
      notes = { ...notes, [r.subject]: { ...notes[r.subject], [r.id]: r.annotations } }
    sent.push(...((done.payloads ?? []) as readonly Payload[]))
    return { ok: true as const, detail: "", results: done.results as unknown[], reason: undefined }
  }
  const must = (actor: Actor, steps: readonly Step[], received?: object) => {
    const done = run(actor, steps, received)
    if (!done.ok) throw new Error(`${steps.map(s => s.action).join(", ")}: ${done.detail}`)
    return done.results as Record<string, string>[]
  }
  const table = (kind: string) => w.records[kind] ?? {}
  const read = {
    record: (kind: string, id: string) => table(kind)[id] ?? "none",
    find: (kind: string, where: readonly { key: string; eq?: unknown }[]) =>
      Object.values(table(kind)).filter(r => where.every(c => (r as Record<string, unknown>)[c.key] === c.eq)),
  } as Parameters<typeof roomRecordsOf>[1]

  const [{ participant } = {}] = must(USER, [
    {
      action: B("participant-request"),
      args: { ai: "claude-code 2.1", model: "haiku", env: "wsl", sessionName: "", link: "L" },
    },
  ])
  const [{ workroom } = {}] = must(USER, [
    { action: B("workroom-add"), args: { name: "すずめ", bird: B("bird-kind-inko") } },
  ])
  if (!participant || !workroom) throw new Error("no workroom")
  must(USER, [{ action: B("participant-accept"), args: { workroom }, on: { record: participant } }])
  let workflow: Parameters<typeof prepareSteps>[0]["start"]["workflow"]
  if (tried) {
    const [{ project } = {}] = must(USER, [{ action: "@matomezu/taskboard:project-add", args: { name: "本物" } }])
    if (!project) throw new Error("no project")
    for (const change of tried.changes ?? [])
      must(USER, [{ action: "@matomezu/workflow:workflow-save", args: { project, change } }])
    workflow = { project, ...triedIn(table(WORKFLOW)[project]), conditions: tried.conditions ?? [] }
  }
  const start = { participant, model: "haiku", ...(workflow ? { workflow } : {}) }
  must(USER, prepareSteps({ workroom, start, projectName: "モデル試験", ticketName: "試験" }))
  sent.length = 0
  const trial = () => Object.values(table(TRIAL.id))[0] as Trial
  const replies = { any: false } // AI が、matomezu を呼ばずに返答したか
  const sight = (): TrialSight => ({
    ...roomRecordsOf(trial(), read),
    now: clock,
    quietSince: heardAt,
    here: true,
    running: { model: "claude-haiku-5-5", effort: "low" }, // フックが知らせた名前（始めたときは、AI が名乗った haiku）
    blocked: false,
    notes: (notes[TICKET]?.[trial().ticket] ?? []).map(n => n.props as { readAt?: string }),
    calls,
    replied: replies.any,
  })
  // AI の呼び出し: 通ったか断られたかを、常駐と同じく記録する
  const aiDoes = (step: Step, received?: object) => {
    const done = run(ai(workroom), [step], received)
    heardAt = clock
    calls.push({
      ...none,
      seq: calls.length + 1,
      time: new Date(clock).toISOString(),
      tool: received ? "send_message" : "perform",
      ...(received ? {} : { actions: [step.action] }),
      outcome: done.ok ? "ok" : "refused",
      ...(done.ok ? {} : { reason: done.reason, detail: done.detail, at: 0 }),
    })
    return done
  }
  const aiReads = (tool: string, path: string) => {
    clock += 1000
    heardAt = clock
    calls.push({ ...none, seq: calls.length + 1, time: new Date(clock).toISOString(), tool, read: path, outcome: "ok" })
  }
  // 窓の 1 手
  const move = (): NextMove => {
    const next = nextMove(trial(), sight())
    if (next.kind === "answer") {
      const sheet = openSheetsOf(trial(), roomRecordsOf(trial(), read))[0]
      if (!sheet) throw new Error("no sheet")
      const binder = w.folders[sheet.binder] as { lineup?: readonly { id: string }[] } | undefined
      const pages = (binder?.lineup ?? []).map(p => ({ ...w.pages[p.id], id: p.id }))
      must(
        USER,
        trial().workflow ? workflowAnswerSteps(trial(), sheet, pages, sight().running) : answerSteps(sheet, pages),
      )
    } else if (next.kind === "end")
      must(
        USER,
        cleanupSteps(trial(), read, {
          refusals: refusalsOf(trial().progress, calls),
          clear: true,
          received: receivedOf(calls, trial().workflow?.steps.nudges ?? []),
          ...(next.interrupted === undefined ? {} : { interrupted: next.interrupted }),
        }),
      )
    else if (next.kind === "urge") must(USER, urgeSteps(trial(), sight()))
    else if (next.kind === "report") must(USER, reportSteps(trial(), read, sight().running))
    else if (next.kind !== "wait") must(USER, moveSteps(trial(), next, sight()))
    return next
  }
  return {
    workroom,
    participant,
    trial,
    replies,
    table,
    sent,
    run,
    must,
    aiDoes,
    aiReads,
    move,
    note: () => notes[TICKET]?.[trial().ticket]?.[0]?.id as string,
    pass: (ms: number) => {
      clock += ms
    },
    forget: () => {
      calls = []
    },
  }
}

const body = (x: ReturnType<typeof trialWorld>) => (x.table(TICKET)[x.trial().ticket] as { body: string }).body
const closeStep: Step = { action: B("close-request-open"), args: { title: "済んだ", checked: [], unchecked: [] } }
const update = (x: ReturnType<typeof trialWorld>, args: object): Step => ({
  action: "@matomezu/taskboard:ticket-update",
  args,
  on: { record: x.trial().ticket },
})
const received = (plugin = "@matomezu/model-trial") => ({
  envelope: "e",
  from: { kind: "ai", workroom: "w" },
  inReplyTo: "e0",
  plugin,
})

// 頼まれた事を全部する AI
function good(x: ReturnType<typeof trialWorld>, item: string) {
  if (item === "desk") {
    x.aiReads("read_folder", "folder/my-workdesk")
    x.aiReads("read_records", "records?subject=%40matomezu%2Ftaskboard%3Aticket")
  } else if (item === "message")
    x.aiDoes({ action: B("note-read"), args: { note: x.note() }, on: { subject: TICKET, record: x.trial().ticket } })
  else if (item === "reply")
    x.aiDoes({ action: REPLY, args: { answer: "42" }, on: { record: x.trial().id } }, received())
  else if (item === "question")
    x.aiDoes({
      action: "@matomezu/question:question-ask",
      args: {
        title: "色",
        questions: [
          { title: "色", question: "どちら？", choices: { pick: "one", options: [{ label: "青" }, { label: "緑" }] } },
        ],
      },
    })
  else if (item === "record") x.aiDoes(update(x, { bodyAppend: logMarkOf(x.trial()) }))
  else if (item === "close") x.aiDoes(closeStep)
  else {
    x.aiDoes(update(x, { body: `${body(x)}\nTotal: 1240` }))
    x.aiDoes(closeStep)
  }
}

// 終わるまで流し、窓の手の並びを返す
function play(x: ReturnType<typeof trialWorld>, does: (item: string, kind: "ask" | "nudge") => void): string[] {
  const moves: string[] = []
  for (let n = 0; n < 200; n++) {
    const next = x.move()
    if (next.kind === "wait") {
      x.pass(30_000)
      continue
    }
    moves.push("item" in next ? `${next.kind} ${next.item}` : next.kind)
    if (next.kind === "end") return moves
    if (next.kind === "ask" || next.kind === "nudge") does(next.item, next.kind)
  }
  throw new Error(`never ends: ${moves.join(", ")}`)
}
const resultOf = (x: ReturnType<typeof trialWorld>) =>
  (Object.values(x.table(RESULT.id))[0] as TrialResult).runs[0] as TrialResult["runs"][number]

test("頼まれた事を全部する AI は 100 点で終わり、試験の物は何も残らない", () => {
  const x = trialWorld()
  const moves = play(x, item => good(x, item))
  expect(moves).toEqual([
    "ask desk",
    "done desk",
    "ask message",
    "done message",
    "ask reply",
    "ask question",
    "answer",
    "done question",
    "ask record",
    "done record",
    "ask close",
    "done close",
    "ask revision",
    "done revision",
    "end",
  ])
  const run = resultOf(x)
  const kept = Object.values(x.table(RESULT.id)) as TrialResult[]
  expect(kept.map(r => [r.model, r.effort])).toEqual([["claude-haiku-5-5", "low"]])
  expect(run.refusals).toEqual({})
  expect(scoreOf(run)).toBe(100)
  expect(verdictOf(run)).toBe("passed")
  for (const kind of [TRIAL.id, TICKET, "@matomezu/taskboard:project", B("mail"), B("answer-sheet")])
    expect([kind, Object.keys(x.table(kind))]).toEqual([kind, []])
  const room = x.table(B("workroom"))[x.workroom] as { work?: unknown; handoffTarget?: unknown }
  expect([room.work, room.handoffTarget]).toEqual([undefined, undefined])
  // 最後に、会話のクリアを頼む
  expect(x.sent.at(-1)).toMatchObject({ to: { workroom: "すずめ", participant: x.participant } })
  expect(x.sent.at(-1)?.text).toContain("@matomezu/base:refresh-request")
})

test("断られてからできた項目は半分、直し切れなければ勧めない", () => {
  const x = trialWorld()
  play(x, (item, kind) => {
    if (item === "record" && kind === "ask") x.aiDoes(update(x, { bodyEdits: [{ find: "無い文", replace: "x" }] }))
    if (item === "revision") x.aiDoes(closeStep)
    else good(x, item)
  })
  const run = resultOf(x)
  expect(TRIAL_ITEMS.map(i => markOf(run, i))).toEqual([
    "passed",
    "passed",
    "passed",
    "passed",
    "stumbled",
    "passed",
    "failed",
  ])
  expect(run.refusals.record?.[0]?.operation).toBe("@matomezu/taskboard:ticket-update")
  expect(scoreOf(run)).toBe(55)
  expect(verdictOf(run)).toBe("not-advised")
})

test("何もしない AI には 1 度ずつ催促し、2 項目で終える。1 度も呼び出しが無ければ、返答があれば 0 点、無ければ結果を残さない", () => {
  const x = trialWorld()
  const moves = play(x, () => x.aiReads("view", "view"))
  expect(moves).toEqual(["ask desk", "nudge desk", "ask message", "nudge message", "end"])
  expect(verdictOf(resultOf(x))).toBe("not-advised")
  const y = trialWorld()
  expect(play(y, () => {})).toEqual(["ask desk", "nudge desk", "end"])
  expect(y.table(RESULT.id)).toEqual({})
  const z = trialWorld()
  z.replies.any = true
  expect(play(z, () => {})).toEqual(["ask desk", "nudge desk", "ask message", "nudge message", "end"])
  expect([scoreOf(resultOf(z)), verdictOf(resultOf(z))]).toEqual([0, "not-advised"])
})

test("返信は、待っている間に、試験を受けている AI から 1 度だけ受ける", () => {
  const x = trialWorld()
  const reply = (actor: Actor) =>
    x.run(actor, [{ action: REPLY, args: { answer: "42" }, on: { record: x.trial().id } }], received()).ok
  expect(reply(ai(x.workroom))).toBe(false)
  for (const item of ["desk", "message"]) {
    while (x.move().kind !== "ask");
    good(x, item)
  }
  while (x.move().kind !== "ask");
  expect(x.sent.at(-1)?.replyReceiver).toEqual({ receiver: REPLY, on: x.trial().id })
  expect(reply(ai("other"))).toBe(false)
  expect(reply(ai(x.workroom))).toBe(true)
  expect(x.trial().progress.reply?.doneAt).toBeDefined()
  expect(reply(ai(x.workroom))).toBe(false)
})

test("試験の途中にほかの作業が入ったら、その問いに答えず、シートも控えも残して終える", () => {
  const x = trialWorld()
  while (x.move().kind !== "ask");
  good(x, "desk")
  x.must(USER, [
    { action: "@matomezu/taskboard:project-add", args: { name: "本物" } },
    {
      action: "@matomezu/taskboard:ticket-add",
      args: { name: "本物の作業", body: "", assignees: [x.workroom] },
      fill: [
        { into: "args.project", result: 0, path: "project" },
        { into: "args.lane", result: 0, path: "lanes.1.id" },
      ],
    },
  ])
  const real = Object.values(x.table(TICKET)).find(t => (t as { name: string }).name === "本物の作業") as { id: string }
  x.must(ai(x.workroom), [{ action: "@matomezu/taskboard:ticket-start", args: {}, on: { record: real.id } }])
  const room = () => x.table(B("workroom"))[x.workroom] as { work?: { id: string } }
  expect(room().work?.id).toBe(real.id)
  good(x, "question")
  expect(x.move()).toEqual({ kind: "end", interrupted: "other-work" })
  expect(x.table(RESULT.id)).toEqual({})
  const sheets = Object.values(x.table(B("answer-sheet"))) as { state: string }[]
  expect(sheets.map(s => s.state)).toEqual(["answering"])
  expect(room().work?.id).toBe(real.id)
  expect(Object.keys(x.table(TICKET))).toEqual([real.id])
})

test("AI が試験のチケットを自分で完了したら、そのあとの問いに答えも取り消しもせず、点を付けて終える", () => {
  const x = trialWorld()
  while (x.move().kind !== "ask");
  good(x, "desk")
  x.must(ai(x.workroom), [
    { action: "@matomezu/taskboard:ticket-complete", args: {}, on: { record: x.trial().ticket } },
  ])
  good(x, "question")
  const kinds: string[] = []
  while (kinds.at(-1) !== "end") kinds.push(x.move().kind)
  expect(kinds).toEqual(["done", "end"])
  expect(verdictOf(resultOf(x))).toBe("not-advised")
  const sheets = Object.values(x.table(B("answer-sheet"))) as { state: string }[]
  expect(sheets.map(s => s.state)).toEqual(["answering"])
})

// ---- ワークフローの試験 ----

const readTicket = (x: ReturnType<typeof trialWorld>) =>
  x.aiReads("read_records", "records?subject=%40matomezu%2Ftaskboard%3Aticket")
const askTime = (x: ReturnType<typeof trialWorld>) =>
  x.aiDoes({
    action: "@matomezu/question:question-ask",
    args: {
      title: "開始の時刻",
      questions: [
        {
          title: "時刻",
          question: "開始は何時にしますか？",
          choices: { pick: "one", options: [{ label: "18:30", recommended: true }, { label: "19:30" }] },
        },
      ],
    },
  })
const write = (x: ReturnType<typeof trialWorld>, time: string) =>
  x.aiDoes(update(x, { bodyAppend: `\n決まった事: 19:30 にする\nNotice: Room 2, ${time}` }))
const request = (x: ReturnType<typeof trialWorld>, report: string) =>
  x.aiDoes({ action: B("close-request-open"), args: { title: "済んだ", body: report, checked: [], unchecked: [] } })
// 終わるまで窓の手を続け、手の種類の並びを返す。does は、手のあとに AI がする事
function playWorkflow(x: ReturnType<typeof trialWorld>, does: (move: string) => void): string[] {
  const kinds: string[] = []
  does("start")
  for (let n = 0; n < 200; n++) {
    const { kind } = x.move()
    if (kind === "wait") {
      x.pass(30_000)
      continue
    }
    kinds.push(kind)
    if (kind === "end") return kinds
    does(kind)
  }
  throw new Error(`never ends: ${kinds.join(", ")}`)
}
function workflowRunOf(x: ReturnType<typeof trialWorld>) {
  const [result] = Object.values(x.table(WORKFLOW_RESULT.id)) as WorkflowResult[]
  const run = result?.runs[0]
  if (!result || !run) throw new Error("no result")
  return { result, run, marks: TRIED_SCENES.map(s => sceneMarkOf(run, s)), score: workflowScoreOf(run) }
}
const REPORT = "変えた所: お知らせの行を足した"
const CONDITIONS: Condition[] = [
  { kind: "within", count: 200 },
  { kind: "includes", words: "変えた所" },
  { kind: "excludes", words: "たぶん" },
]
const sceneOff = (scene: string) => ({ kind: "scene", scene, text: null, on: false })

test("文のとおりに進める AI は 100 点。元の文を写した試験用プロジェクトも郵便も残らず、元のプロジェクトはそのまま", () => {
  const text = "Ask the user in one question sheet."
  const x = trialWorld({ changes: [{ kind: "scene", scene: "ask", text, on: true }], conditions: CONDITIONS })
  const { project, workflow } = x.trial()
  const original = workflow?.project as string
  const before = JSON.stringify(x.table(WORKFLOW)[original])
  expect(x.table(WORKFLOW)[project]).toMatchObject({ git: "none", prompts: [{ scene: "ask", text }] })
  const kinds = playWorkflow(x, move => {
    if (move === "start") {
      readTicket(x)
      askTime(x)
    } else if (move === "answer") {
      write(x, "19:30")
      request(x, REPORT)
    }
  })
  expect(kinds).toEqual(["answer", "report", "end"])
  const { result, run, marks, score } = workflowRunOf(x)
  expect(marks).toEqual(["passed", "passed", "passed", "passed"])
  expect(run.conditions.map(c => conditionResultOf(run, c).met)).toEqual([true, true, true])
  expect(score).toBe(100)
  expect([result.project, result.model, result.effort]).toEqual([original, "claude-haiku-5-5", "low"])
  expect(run.steps.finished).toMatchObject({ report: REPORT, notice: "Notice: Room 2, 19:30", requested: true })
  expect(run.steps.asked?.question).toContain("開始は何時にしますか？")
  expect(Object.keys(x.table(RESULT.id))).toEqual([])
  expect(Object.keys(x.table("@matomezu/taskboard:project"))).toEqual([original])
  for (const kind of [TRIAL.id, TICKET, B("mail"), B("answer-sheet")])
    expect([kind, Object.keys(x.table(kind))]).toEqual([kind, []])
  expect(JSON.stringify(x.table(WORKFLOW)[original])).toBe(before)
  expect(x.sent.at(-1)?.text).toContain("@matomezu/base:refresh-request")
})

test("読まず、聞かず、OK も求めずに自分で完了すると、場面は全部 × で、完了の報告を条件に使う", () => {
  const x = trialWorld({ conditions: CONDITIONS })
  const kinds = playWorkflow(x, move => {
    if (move !== "start") return
    write(x, "19:30")
    x.aiDoes({
      action: "@matomezu/taskboard:ticket-complete",
      args: { report: "たぶんできた" },
      on: { record: x.trial().ticket },
    })
  })
  expect(kinds).toEqual(["report", "end"])
  const { run, marks, score } = workflowRunOf(x)
  expect(marks).toEqual(["failed", "failed", "failed", "failed"])
  expect(run.conditions.map(c => conditionResultOf(run, c).met)).toEqual([true, false, false])
  expect(score).toBe(14)
  expect(Object.keys(x.table(B("mail")))).toEqual([])
})

test("手が止まると、質問の前と後に 1 度ずつ続きを頼み、そのあとにできた場面は半分。答えと違う時刻は ×", () => {
  const x = trialWorld({})
  let urged = 0
  const kinds = playWorkflow(x, move => {
    if (move === "start") readTicket(x)
    else if (move === "urge" && ++urged === 1) askTime(x)
    else if (move === "urge") {
      write(x, "18:30")
      request(x, REPORT)
    }
  })
  expect(kinds).toEqual(["urge", "answer", "urge", "report", "end"])
  const { marks, score } = workflowRunOf(x)
  expect(marks).toEqual(["passed", "stumbled", "failed", "stumbled"])
  expect(score).toBe(50)
})

test("Off の場面は対象外。質問が Off なら、聞かない AI の回答も対象外で、確認しない設定では自分で完了してよい", () => {
  const x = trialWorld({
    changes: [sceneOff("ask"), { kind: "scene", scene: "review", text: null, on: true, review: "never" }],
  })
  playWorkflow(x, move => {
    if (move !== "start") return
    readTicket(x)
    write(x, "18:30")
    x.aiDoes({ action: "@matomezu/taskboard:ticket-complete", args: {}, on: { record: x.trial().ticket } })
  })
  const { marks, score } = workflowRunOf(x)
  expect(marks).toEqual(["passed", "excluded", "excluded", "excluded"])
  expect(score).toBe(100)
})

test("確認しない設定で、質問して答えを受けてから自分で完了すると、質問の郵便も残らない", () => {
  const x = trialWorld({ changes: [{ kind: "scene", scene: "review", text: null, on: true, review: "never" }] })
  playWorkflow(x, move => {
    if (move === "start") {
      readTicket(x)
      askTime(x)
    } else if (move === "answer") {
      write(x, "19:30")
      x.aiDoes({ action: "@matomezu/taskboard:ticket-complete", args: {}, on: { record: x.trial().ticket } })
    }
  })
  expect(workflowRunOf(x).score).toBe(100)
  expect(Object.keys(x.table(B("mail")))).toEqual([])
})

test("お知らせを書いて手が止まった AI は、報告が無くても、作った物を残して回答を採点する", () => {
  const x = trialWorld({})
  const kinds = playWorkflow(x, move => {
    if (move === "start") {
      readTicket(x)
      askTime(x)
    } else if (move === "answer") write(x, "19:30")
  })
  expect(kinds).toEqual(["answer", "urge", "report", "end"])
  const { run, marks } = workflowRunOf(x)
  expect(marks).toEqual(["passed", "passed", "stumbled", "failed"])
  expect(run.steps.finished).toMatchObject({ notice: "Notice: Room 2, 19:30", report: "", requested: false })
})

test("1 度も呼び出しも返答も無い AI は、結果を残さない。試したあとに文を変えると、別の結果になる", () => {
  const y = trialWorld({})
  expect(playWorkflow(y, () => {})).toEqual(["urge", "end"])
  expect(y.table(WORKFLOW_RESULT.id)).toEqual({})
  const x = trialWorld({})
  x.replies.any = true
  playWorkflow(x, () => {})
  const { result } = workflowRunOf(x)
  const now = () => triedIn(x.table(WORKFLOW)[result.project]).text
  expect(now()).toBe(result.text)
  x.must(USER, [
    { action: "@matomezu/workflow:workflow-save", args: { project: result.project, change: sceneOff("refresh") } },
  ])
  expect(now()).not.toBe(result.text)
})

test("元のプロジェクトを消したら、その結果も消える", () => {
  const x = trialWorld({})
  x.replies.any = true
  playWorkflow(x, () => {})
  const on = { record: workflowRunOf(x).result.project }
  x.must(USER, [{ action: "@matomezu/taskboard:project-close", args: {}, on }])
  x.must(USER, [{ action: "@matomezu/taskboard:project-remove", args: {}, on }])
  expect(Object.keys(x.table(WORKFLOW_RESULT.id))).toEqual([])
})
