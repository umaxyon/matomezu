// モデル試験の用意・進行・片付けの手順と、試験の許し（runBulk に渡すアクションの並び）。どれも 1 度に全部行うか、全部行わない。
// 試験用プロジェクトとそのチケットは taskboard の物なので、アクションと種類を id で名指す
import { z } from "zod"
import { type BulkStep, NO_ON, NO_RECORD, type RecordReader, type SubjectId } from "../../plugin-api"
import {
  ANSWER_RECEIPT,
  ANSWER_SHEET,
  type AnswerReceiptRow,
  type AnswerSheet,
  CLOSE_REQUEST,
  MAIL,
  WORKROOM,
  workroomIn,
} from "../base"
import type { ArgsOfTrialEnd, ArgsOfTrialStart, ArgsOfTrialStep, ArgsOfWorkflowStep } from "./actions"
import { kit } from "./kit"
import { type NextMove, openSheetsOf, receiptsFrom, type TrialSight } from "./next-move"
import { ALLOW_SET } from "./request-actions"
import { NOTE_TEXT, REVISE_AGAIN_TEXT, REVISE_TEXT, TICKET_BODY } from "./tasks"
import { PROJECT, runningOf, TICKET, type Trial } from "./trial"
import { isAboutTime, isLateTime, LATE_ANSWER, NOTICE_BODY, noticeIn, REPORT_LENGTH_MAX } from "./workflow-part"

// 試験用プロジェクトの雛形のレーンの並び（始める前・作業中・完了）の、作業中のレーンの番号
const WORKING_LANE = 1

// 用意: 試験用プロジェクトを作り（Git なし。納品の確かめを求めさせない。ワークフローの試験なら、元のプロジェクトの文を写す）、ワークルーム workroom を担当にしたチケットを作業中のレーンに足し、試験を始める。
// 同じ書き込みなので、AI がチケットを知らされた時には、呼び出しの記録が始まっている
export function prepareSteps(given: {
  workroom: string
  start: Omit<ArgsOfTrialStart, "project" | "ticket">
  settings?: Readonly<Record<string, unknown>> // ペアリングしたホストから届いたワークフローの設定（無ければ、試すプロジェクトの物を写す）
  projectName: string
  ticketName: string
}): BulkStep[] {
  const project = (into: string) => ({ into, result: 0, path: "project" })
  const { workflow } = given.start
  const copied = given.settings ? { settings: given.settings } : { from: workflow?.project }
  return [
    { action: "@matomezu/taskboard:project-add", args: { name: given.projectName, trial: true }, on: NO_ON, fill: [] },
    {
      ...(workflow
        ? { action: "@matomezu/workflow:workflow-copy", args: copied }
        : { action: "@matomezu/workflow:workflow-save", args: { change: { kind: "git", git: "none" } } }),
      on: NO_ON,
      fill: [project("args.project")],
    },
    {
      action: "@matomezu/taskboard:ticket-add",
      args: { name: given.ticketName, body: workflow ? NOTICE_BODY : TICKET_BODY, assignees: [given.workroom] },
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

// 次の一手 move（頼む・催促する・できたと残す）を行う手順。伝言と差し戻しは、それ自体が AI に届くので、進みの記録からは送らせない。
// calls は今までの呼び出しの記録（古い順）で、頼むときに、最後の物の時点を進みに残す。running は、結果を残すモデルと effort を合わせるのに使う
export function moveSteps(
  trial: Trial,
  move: Extract<NextMove, { kind: "ask" | "nudge" | "done" }>,
  { calls, running }: Pick<TrialSight, "calls" | "running">,
): BulkStep[] {
  const { item } = move
  const last = calls.at(-1)
  const recorded = (args: Omit<ArgsOfTrialStep, "item" | "afterCall" | "running">) =>
    step(kit.name("trial-step"), trial.id, {
      item,
      ...args,
      running: runningOf(trial, running),
      ...(args.step === "asked" && last ? { afterCall: last.time } : {}),
    })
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

const PAGE = z.object({
  id: z.string(),
  question: z.string().default(""),
  choices: z.object({ options: z.array(z.object({ id: z.string(), label: z.string() })) }).optional(),
})

// ワークフローの試験で、アンサーシート sheet の問い pages に答える手順。決まっていない時刻の問いには遅い方を答え、答えたことを進みに残す。
// ほかの問いには、選択肢があれば最初の物、無ければ任せると答える
export function workflowAnswerSteps(
  trial: Trial,
  sheet: Sheet,
  pages: readonly { id: string }[],
  running: TrialSight["running"],
): BulkStep[] {
  const read = pages.map(page => {
    const { question, choices } = PAGE.safeParse(page).data ?? { question: "", choices: undefined }
    const options = choices?.options ?? []
    const text = [question, ...options.map(o => o.label)].join("\n")
    const late = options.find(o => isLateTime(o.label))
    const answer = isAboutTime(text)
      ? { ...(late ? { chosen: [late.id] } : {}), text: LATE_ANSWER }
      : options[0]
        ? { chosen: [options[0].id] }
        : { text: "Decide this yourself." }
    return { id: page.id, text, about: isAboutTime(text), answer }
  })
  const about = read.find(p => p.about)
  return [
    ...read.map(p =>
      step("@matomezu/base:answer-sheet-answer", sheet.id, { book: sheet.book, page: p.id, answer: p.answer }),
    ),
    settled(sheet, "submitted"),
    workflowStep(
      trial,
      {
        kind: "answered",
        sheet: sheet.id,
        ...(about ? { question: about.text.slice(0, REPORT_LENGTH_MAX) } : {}),
      },
      running,
    ),
  ]
}

const workflowStep = (trial: Trial, given: ArgsOfWorkflowStep["step"], running: TrialSight["running"]) =>
  step(kit.name("workflow-step"), trial.id, { step: given, running: runningOf(trial, running) })

// ワークフローの試験で、手の止まった AI に続きを頼む手順
export function urgeSteps(trial: Trial, { calls, running }: Pick<TrialSight, "calls" | "running">): BulkStep[] {
  const last = calls.at(-1)
  return [workflowStep(trial, { kind: "nudged", ...(last ? { afterCall: last.time } : {}) }, running)]
}

// ワークフローの試験で、AI の報告（クローズリクエスト郵便か、チケット完了郵便の本文）と作った物を進みに残す手順
export function reportSteps(trial: Trial, read: Read, running: TrialSight["running"]): BulkStep[] {
  const { requests, body = "" } = roomRecordsOf(trial, read)
  const asking = requests.find(r => r.state === "asking")
  const mail = trialMailsOf(trial, read, new Set(asking ? [asking.id] : [])).find(m =>
    asking ? m.props.request === asking.id : m.mail === COMPLETED_MAIL,
  )
  const report = (asking ? mail?.props.body : mail?.props.report) ?? ""
  return [
    workflowStep(
      trial,
      { kind: "finished", requested: asking !== undefined, report, notice: noticeIn(body).slice(0, REPORT_LENGTH_MAX) },
      running,
    ),
  ]
}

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
  CLOSE_REQUEST.id,
  MAIL.id,
  WORKROOM.id,
] as const satisfies readonly SubjectId[]

type Read = Pick<RecordReader, "record" | "find">
const TICKET_STATE = z.object({ id: z.string(), body: z.string().default(""), completedAt: z.string().optional() })
const PROJECT_STATE = z.object({ closed: z.boolean() })
const COMPLETED_MAIL = "@matomezu/taskboard:ticket-completed-mail"
interface TrialMail {
  id: string
  mail: string
  to?: { kind: string; id: string }
  props: { sheet?: string; request?: string; body?: string; report?: string }
}
// 試験で届いた郵便: 試験で作られた物 made（シート・控え・クローズリクエストの id）の郵便と、試験のチケットの完了の郵便
const trialMailsOf = (trial: Trial, read: Read, made: ReadonlySet<string>): TrialMail[] =>
  (read.find(MAIL.id, []) as unknown as readonly TrialMail[]).filter(
    m =>
      made.has(m.props.sheet ?? "") ||
      made.has(m.props.request ?? "") ||
      (m.mail === COMPLETED_MAIL && m.to?.id === trial.ticket),
  )
const ticketOf = (trial: Trial, read: Read) => TICKET_STATE.safeParse(read.record(TICKET, trial.ticket)).data

// 本文は、呼ぶ側が試験のチケットを全部持っている間だけ正しい（持っていなければ空）
// 試験のチケットの本文と、試験を受けているワークルームのシート・控え・試験のチケットのクローズリクエストと、今の作業
export function roomRecordsOf(trial: Trial, read: Read) {
  const where = [{ key: "workroom", eq: trial.workroom }]
  const room = workroomIn(read, trial.workroom)
  const requests = read.find(CLOSE_REQUEST.id, where) as readonly (TrialSight["requests"][number] & {
    work: { id: string }
  })[]
  const current = room === NO_RECORD ? undefined : room.work?.id
  const ticket = ticketOf(trial, read)
  const work: TrialSight["work"] = current === undefined ? "none" : current === trial.ticket ? "trial" : "other"
  return {
    work,
    body: ticket?.body,
    completed: ticket?.completedAt !== undefined,
    sheets: read.find(ANSWER_SHEET.id, where) as readonly AnswerSheet[],
    receipts: read.find(ANSWER_RECEIPT.id, where) as readonly AnswerReceiptRow[],
    requests: requests.filter(r => r.work.id === trial.ticket),
  }
}

// 試験用プロジェクト id を消す手順: finish で残るチケットを完了し（作業を離れる知らせが、引継ぎの対象にならずに済む）、remove で閉じて消す
function projectSteps(id: string, read: Read): { finish: BulkStep[]; remove: BulkStep[] } {
  const project = PROJECT_STATE.safeParse(read.record(PROJECT, id)).data
  if (!project) return { finish: [], remove: [] }
  const open = read.find(TICKET, [{ key: "project", eq: id }]).flatMap(t => {
    const ticket = TICKET_STATE.safeParse(t).data
    return ticket && ticket.completedAt === undefined ? [ticket.id] : []
  })
  return {
    finish: open.map(ticket => step("@matomezu/taskboard:ticket-complete", ticket)),
    remove: [
      ...(project.closed ? [] : [step("@matomezu/taskboard:project-close", id)]),
      step("@matomezu/taskboard:project-remove", id),
    ],
  }
}

// どの試験からも指されずに残った、試験用プロジェクト id を片付ける手順
export function leftoverSteps(id: string, read: Read): BulkStep[] {
  const { finish, remove } = projectSteps(id, read)
  return [...finish, ...remove]
}

// 片付け: 答えを待つシートを取り消し、チケットを完了し、試験で届いた郵便と試験用プロジェクトを消し、試験を終えて結果を残す（最後の手順）。
// 済んでいる物と、もう無い物は飛ばす。今の作業が試験のチケットでなければ、試験の物と限らないシートと控えには触れない。ほかの作業に替わっていれば、会話のクリアも頼まない
export function cleanupSteps(trial: Trial, read: Read, { clear, ...end }: ArgsOfTrialEnd): BulkStep[] {
  const { finish, remove } = projectSteps(trial.project, read)
  const made = roomRecordsOf(trial, read)
  const sheets = made.work === "trial" ? openSheetsOf(trial, made) : []
  const receipts = made.work === "trial" ? receiptsFrom(trial, made, trial.startedAt) : []
  const answered = trial.workflow?.steps.sheets ?? []
  const asked = new Set([...[...sheets, ...receipts, ...made.requests].map(r => r.id), ...answered])
  const mails = trialMailsOf(trial, read, asked)
  return [
    ...sheets.map(sheet => settled(sheet, "cancelled")),
    ...finish,
    ...mails.map(m => step("@matomezu/base:mail-remove", m.id)),
    ...remove,
    step(kit.name("trial-end"), trial.id, { ...end, ...(clear && made.work !== "other" ? { clear } : {}) }),
  ]
}

// 許し: ペアリングしたホスト pairedHost（レコードの id）に試験を許す。そのホストのプラグインメッセージの許可 accepted がまだなら、先に入れる
export const allowSteps = (pairedHost: string, accepted: boolean): BulkStep[] => [
  ...(accepted
    ? []
    : [
        {
          action: "@matomezu/network:paired-host-receiver-payloads-set",
          args: { receiverPayloads: "accepted" },
          on: { record: pairedHost },
          fill: [],
        } satisfies BulkStep,
      ]),
  { action: ALLOW_SET.id, args: { pairedHost, allowed: true }, on: NO_ON, fill: [] },
]
