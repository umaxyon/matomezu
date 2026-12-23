// モデル試験の用意と片付けの手順（runBulk に渡すアクションの並び）。どちらも 1 度に全部行うか、全部行わない。
// 試験用プロジェクトとそのチケットは taskboard の物なので、アクションと種類を id で名指す
import { z } from "zod"
import { type BulkStep, NO_ON, type RecordReader, type SubjectId } from "../../plugin-api"
import type { ArgsOfTrialEnd, ArgsOfTrialStart } from "./actions"
import { kit } from "./kit"
import type { Trial } from "./trial"

const PROJECT = "@matomezu/taskboard:project" satisfies SubjectId
const TICKET = "@matomezu/taskboard:ticket" satisfies SubjectId

// 試験用プロジェクトの雛形のレーンの並び（始める前・作業中・完了）の、作業中のレーンの番号
const WORKING_LANE = 1

// 用意: 試験用プロジェクトを作り、ワークルーム workroom を担当にしたチケットを作業中のレーンに足し、試験を始める。
// 同じ書き込みなので、AI がチケットを知らされた時には、呼び出しの記録が始まっている
export function prepareSteps(given: {
  workroom: string
  start: Omit<ArgsOfTrialStart, "project" | "ticket">
  projectName: string
  ticket: { name: string; body: string }
}): BulkStep[] {
  const project = (into: string) => ({ into, result: 0, path: "project" })
  return [
    { action: "@matomezu/taskboard:project-add", args: { name: given.projectName, trial: true }, on: NO_ON, fill: [] },
    {
      action: "@matomezu/taskboard:ticket-add",
      args: { ...given.ticket, assignees: [given.workroom] },
      on: NO_ON,
      fill: [project("args.project"), { into: "args.lane", result: 0, path: `lanes.${WORKING_LANE}.id` }],
    },
    {
      action: kit.name("trial-start"),
      args: given.start,
      on: NO_ON,
      fill: [project("args.project"), { into: "args.ticket", result: 1, path: "ticket" }],
    },
  ]
}

const TICKET_STATE = z.object({ completedAt: z.string().optional() })
const PROJECT_STATE = z.object({ closed: z.boolean() })

// 片付け: チケットを完了し（作業を離れる知らせが、引継ぎの対象にならずに済む）、試験用プロジェクトを閉じて消し、試験を終えて結果を残す。
// 済んでいる物と、もう無い物は飛ばす
export function cleanupSteps(trial: Trial, read: Pick<RecordReader, "record">, end: ArgsOfTrialEnd): BulkStep[] {
  const step = (action: string, record: string, args: unknown = {}): BulkStep => ({
    action,
    args,
    on: { record },
    fill: [],
  })
  const ticket = TICKET_STATE.safeParse(read.record(TICKET, trial.ticket)).data
  const project = PROJECT_STATE.safeParse(read.record(PROJECT, trial.project)).data
  return [
    ...(ticket && ticket.completedAt === undefined ? [step("@matomezu/taskboard:ticket-complete", trial.ticket)] : []),
    ...(project && !project.closed ? [step("@matomezu/taskboard:project-close", trial.project)] : []),
    ...(project ? [step("@matomezu/taskboard:project-remove", trial.project)] : []),
    step(kit.name("trial-end"), trial.id, end),
  ]
}
