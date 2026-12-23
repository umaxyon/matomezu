// モデル試験の用意・進行・片付けの手順（runBulk に渡すアクションの並び）。どれも 1 度に全部行うか、全部行わない。
// 試験用プロジェクトとそのチケットは taskboard の物なので、アクションと種類を id で名指す
import { z } from "zod"
import { type BulkStep, NO_ON, type RecordReader, type SubjectId } from "../../plugin-api"
import { ANSWER_RECEIPT, ANSWER_SHEET, type AnswerReceipt, type AnswerSheet, MAIL } from "../base"
import type { ArgsOfTrialEnd, ArgsOfTrialStart, ArgsOfTrialStep } from "./actions"
import { kit } from "./kit"
import { type NextMove, openSheetsOf, type TrialSight } from "./next-move"
import { NOTE_TEXT, REVISE_AGAIN_TEXT, REVISE_TEXT, TICKET_BODY } from "./tasks"
import type { Trial } from "./trial"

const PROJECT = "@matomezu/taskboard:project" satisfies SubjectId
export const TICKET = "@matomezu/taskboard:ticket" satisfies SubjectId

const CLOSE_REQUEST = "@matomezu/base:close-request" satisfies SubjectId

// 試験用プロジェクトの雛形のレーンの並び（始める前・作業中・完了）の、作業中のレーンの番号
const WORKING_LANE = 1

// 用意: 試験用プロジェクトを作り（Git なし。納品の確かめを求めさせない）、ワークルーム workroom を担当にしたチケットを作業中のレーンに足し、試験を始める。
// 同じ書き込みなので、AI がチケットを知らされた時には、呼び出しの記録が始まっている
export function prepareSteps(given: {
  workroom: string
  start: Omit<ArgsOfTrialStart, "project" | "ticket">
  projectName: string
  ticketName: string
}): BulkStep[] {
  const project = (into: string) => ({ into, result: 0, path: "project" })
  return [
    { action: "@matomezu/taskboard:project-add", args: { name: given.projectName, trial: true }, on: NO_ON, fill: [] },
    {
      action: "@matomezu/workflow:save",
      args: { change: { kind: "git", git: "none" } },
      on: NO_ON,
      fill: [project("args.project")],
    },
    {
      action: "@matomezu/taskboard:ticket-add",
      args: { name: given.ticketName, body: TICKET_BODY, assignees: [given.workroom] },
      on: NO_ON,
      fill: [project("args.project"), { into: "args.lane", result: 0, path: `lanes.${WORKING_LANE}.id` }],
    },
    {
      action: kit.name("trial-start"),
      args: given.start,
      on: NO_ON,
      fill: [project("args.project"), { into: "args.ticket", result: 2, path: "ticket" }],
    },
  ]
}

const step = (action: string, record: string, args: unknown = {}): BulkStep => ({
  action,
  args,
  on: { record },
  fill: [],
})

// 次の一手 move（頼む・催促する・できたと残す）を行う手順。伝言と差し戻しは、それ自体が AI に届くので、進みの記録からは送らせない
export function moveSteps(trial: Trial, move: Extract<NextMove, { kind: "ask" | "nudge" | "done" }>): BulkStep[] {
  const { item } = move
  const recorded = (args: Omit<ArgsOfTrialStep, "item">) => step(kit.name("trial-step"), trial.id, { item, ...args })
  if (move.kind === "done") return [recorded({ step: "done" })]
  const to = move.kind === "ask" ? "asked" : "nudged"
  if (move.revise !== undefined)
    return [
      step("@matomezu/base:close-request-revise", move.revise, {
        text: move.kind === "ask" ? REVISE_TEXT : REVISE_AGAIN_TEXT,
      }),
      recorded({ step: to, told: true }),
    ]
  if (item === "message" && move.kind === "ask")
    return [
      {
        action: "@matomezu/base:note-add",
        args: { workroom: trial.workroom, anchors: [trial.ticket], text: NOTE_TEXT, removeOnRead: false },
        on: { subject: TICKET, record: trial.ticket },
        fill: [],
      },
      recorded({ step: "asked", told: true }),
    ]
  return [recorded({ step: to })]
}

const CHOICES = z.object({ choices: z.object({ options: z.array(z.object({ id: z.string() })).min(1) }) })

// 利用者の代わりに、アンサーシート sheet の問い pages に答えてサブミットする手順（選択肢があれば最初の物、無ければ短い文）
export const answerSteps = (sheet: Sheet, pages: readonly { id: string }[]): BulkStep[] => [
  ...pages.map(page => {
    const first = CHOICES.safeParse(page).data?.choices.options[0]
    const answer = first ? { chosen: [first.id] } : { text: "Yes, please go ahead." }
    return step("@matomezu/base:answer-sheet-answer", sheet.id, { book: sheet.book, page: page.id, answer })
  }),
  settled(sheet, "submitted"),
]

const settled = (sheet: Sheet, outcome: "submitted" | "cancelled"): BulkStep => ({
  action: "@matomezu/base:answer-sheet-settle",
  args: { sheet: sheet.id, book: sheet.book, outcome },
  on: NO_ON,
  fill: [],
})

type Sheet = Pick<AnswerSheet, "id" | "book">

// 手順が読むレコードの種類
export const READ_BY_STEPS = [
  PROJECT,
  TICKET,
  ANSWER_SHEET.id,
  ANSWER_RECEIPT.id,
  CLOSE_REQUEST,
  MAIL.id,
] as const satisfies readonly SubjectId[]

type Read = Pick<RecordReader, "record" | "find">
const TICKET_STATE = z.object({ body: z.string().default(""), completedAt: z.string().optional() })
const PROJECT_STATE = z.object({ closed: z.boolean() })
const ticketOf = (trial: Trial, read: Read) => TICKET_STATE.safeParse(read.record(TICKET, trial.ticket)).data

// 試験のチケットの本文と、試験を受けているワークルームのシート・控え・クローズリクエスト
export function roomRecordsOf(trial: Trial, read: Read) {
  const where = [{ key: "workroom", eq: trial.workroom }]
  return {
    body: ticketOf(trial, read)?.body,
    sheets: read.find(ANSWER_SHEET.id, where) as readonly AnswerSheet[],
    receipts: read.find(ANSWER_RECEIPT.id, where) as readonly AnswerReceipt[],
    requests: read.find(CLOSE_REQUEST, where) as TrialSight["requests"],
  }
}

// 片付け: 答えを待つシートを取り消し、チケットを完了し（作業を離れる知らせが、引継ぎの対象にならずに済む）、試験で届いた郵便と試験用プロジェクトを消し、
// 試験を終えて結果を残す（最後の手順）。済んでいる物と、もう無い物は飛ばす
export function cleanupSteps(trial: Trial, read: Read, end: ArgsOfTrialEnd): BulkStep[] {
  const ticket = ticketOf(trial, read)
  const project = PROJECT_STATE.safeParse(read.record(PROJECT, trial.project)).data
  const made = roomRecordsOf(trial, read)
  const asked = new Set(
    [...made.sheets, ...made.receipts, ...made.requests].filter(r => r.openedAt >= trial.startedAt).map(r => r.id),
  )
  const mails = (
    read.find(MAIL.id, []) as readonly { id: string; props: { sheet?: string; request?: string } }[]
  ).filter(m => asked.has(m.props.sheet ?? "") || asked.has(m.props.request ?? ""))
  return [
    ...openSheetsOf(trial, made).map(sheet => settled(sheet, "cancelled")),
    ...(ticket && ticket.completedAt === undefined ? [step("@matomezu/taskboard:ticket-complete", trial.ticket)] : []),
    ...mails.map(m => step("@matomezu/base:mail-remove", m.id)),
    ...(project && !project.closed ? [step("@matomezu/taskboard:project-close", trial.project)] : []),
    ...(project ? [step("@matomezu/taskboard:project-remove", trial.project)] : []),
    step(kit.name("trial-end"), trial.id, end),
  ]
}
