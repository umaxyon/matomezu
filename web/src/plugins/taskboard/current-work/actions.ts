// カレントワークのアクション: チケットを始める（ticket-start。カレントワークを取り替える）・担当とレーンを保って切り替える（ticket-switch）・チケットから抜ける（ticket-leave）。
// いずれもチケットが対象で、カレントワークは others で書く。
// ticket-switch で管理者が指定するときを除き、AI は自分のワークルームだけを動かす（workroom を受けない）。利用者は workroom でワークルームを選ぶ
import { z as zod } from "zod"
import { type Actor, idRef, isAI, NO_RECORD, NO_WORKROOM, workroomOfActor } from "../../../plugin-api"
import { isAdminActor, READS_ADMIN, READS_WORKROOM_KEYS } from "../../base"
import { byOf, type Records, readsBy, workroomsOf } from "../by"
import { kit } from "../kit"
import { laneToWorkOn } from "../project"
import { projectOf } from "../project/actions"
import { TICKET, type WholeTicket } from "../ticket"
import { resolve } from "../ticket/resolve"
import { HISTORY_SUBJECT, leaveRow, startRow } from "../ticket-history/rows"
import {
  CURRENT_WORK,
  currentWorkSet,
  currentWorksOf,
  NO_TICKET,
  nextWorkOf,
  openTicketsIn,
  READS_ASSIGNED_TICKETS,
  READS_CURRENT_WORK,
  READS_PROJECTS,
  staysCurrent,
  workingTicketsOf,
} from "./work"

const WORKROOM_ARG = idRef(zod.string().min(1)).optional()

// 動かすワークルーム: AI は自分のワークルーム（workroom を渡せば断る）、利用者は workroom（id か名前）
function workroomFor(actor: Actor, ref: string | undefined, ctx: Records): { id: string } | { declined: string } {
  if (isAI(actor)) {
    if (ref !== undefined) return { declined: "an AI works for its own workroom only: leave workroom out" }
    const own = workroomOfActor(actor)
    return own === NO_WORKROOM ? { declined: "the workroom of the AI is not there" } : { id: own }
  }
  if (ref === undefined) return { declined: "choose the workroom with workroom" }
  return resolve(ref, workroomsOf(ctx), "workroom")
}

// 利用者が workroom を名前で指せるように、ワークルームの索引キーも読む
const readsFor = (actor: Actor) => [
  READS_CURRENT_WORK,
  ...(isAI(actor) ? [] : [READS_WORKROOM_KEYS]),
  ...readsBy(actor),
]

export const TICKET_START = kit.defineAction({
  id: "ticket-start",
  title: "start ticket",
  aiDescription:
    "Make the ticket named by on.record your workroom's current ticket (the user names the workroom with workroom; an AI leaves it out). The ticket is moved to the working lane of its project when it is not in it (not when it is your current ticket already: then its lane stays), and your workroom is added to its assignees when it is not one of them. The ticket your workroom was working on before stays assigned to it, but is not its current ticket any more (it can become current again when this one ends, as current work tells, only while it is in the working lane). You do not need this when your workroom gets its first current ticket: a workroom with no current ticket gets one by itself when it is assigned to a ticket in the working lane of its project, or a ticket it is assigned to comes into one. Refused when the project has no working lane or the ticket is completed. Returns the workroom's id, the ticket it was working on before (or none) and the ticket's lane.",
  target: TICKET.id,
  writes: [CURRENT_WORK.id, HISTORY_SUBJECT],
  reads: (_args, actor) => readsFor(actor),
  args: zod.strictObject({ workroom: WORKROOM_ARG }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the ticket to start with on.record" }
    const project = projectOf(ctx, now.project)
    if (project === NO_RECORD) return { declined: "the project of the ticket is not there" }
    const room = workroomFor(ctx.actor, args.workroom, ctx)
    if ("declined" in room) return room
    const works = currentWorksOf(ctx)
    const work = works.find(w => w.id === room.id)
    // もうカレントチケットなら、作業中のレーンより右へ進めてあっても戻さない
    const lane = work && staysCurrent(work, now, project) ? now.lane : laneToWorkOn(project, now.lane)
    if (typeof lane !== "string") return lane
    const before = work?.ticket ?? NO_TICKET
    const assignees = now.assignees.includes(room.id) ? now.assignees : [...now.assignees, room.id]
    const changed = lane !== now.lane || assignees !== now.assignees
    const next: WholeTicket = changed ? { ...now, lane, assignees, updatedAt: ctx.now } : now
    // このワークルームの取り替え（ほかの担当のカレントワークは、チケットの変わりに応じるフォローステップが直す）
    const others = before === now.id ? [] : [currentWorkSet(room.id, now.id, work)]
    const by = byOf(ctx.actor, ctx)
    if (!by) return { declined: "the workroom of the AI is not there" }
    const row = startRow({ id: ctx.newId(), ticket: now.id, at: ctx.now, by }, room.id, before !== now.id, now, next)
    const writes = row ? [...others, row] : others
    return {
      next,
      ...(writes.length > 0 ? { others: writes } : {}),
      result: { workroom: room.id, previous: before, lane },
    }
  },
})

const CLOSE_REQUEST = "@matomezu/base:close-request"

export const TICKET_SWITCH = kit.defineAction({
  id: "ticket-switch",
  title: "switch current ticket",
  aiDescription:
    "Before working or asking questions on another assigned ticket, make it current with on.record. Leaves both tickets' assignees and lanes unchanged. The ticket must be assigned to the workroom and in the working lane or a later ongoing lane before done. Omit workroom for yourself. Only the administrator or user can name another workroom (id or name). Follow the user's and administrator's order and waiting instructions. While waiting for integration without an order, proceed only with a single other assigned ticket in a working lane. Ask the user if several. Cannot switch away with an asking or okayed close request. Returns workroom, previous ticket (or none) and lane.",
  target: TICKET.id,
  writes: [CURRENT_WORK.id, HISTORY_SUBJECT],
  args: zod.strictObject({ workroom: WORKROOM_ARG }),
  reads: (args, actor) => [
    ...readsFor(actor),
    ...(isAI(actor) && args.workroom !== undefined ? [READS_ADMIN, READS_WORKROOM_KEYS] : []),
    ...["asking", "okayed"].map(
      eq =>
        ({
          subject: CLOSE_REQUEST,
          where: [{ key: "state", eq }],
          keysOnly: true,
        }) as const,
    ),
  ],
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the ticket to switch to with on.record" }
    const room =
      args.workroom !== undefined && isAI(ctx.actor) && isAdminActor(ctx.actor, ctx)
        ? resolve(args.workroom, workroomsOf(ctx), "workroom")
        : workroomFor(ctx.actor, args.workroom, ctx)
    if ("declined" in room) return room
    if (!staysCurrent({ id: room.id, ticket: now.id }, now, projectOf(ctx, now.project)))
      return {
        declined: "choose a ticket assigned to the workroom in the working lane or a later ongoing lane before done",
      }
    const work = currentWorksOf(ctx).find(w => w.id === room.id)
    const previous = work?.ticket ?? NO_TICKET
    const result = { workroom: room.id, previous, lane: now.lane }
    if (previous === now.id) return { next: now, result }
    if (Object.values(ctx.keys?.[CLOSE_REQUEST] ?? {}).some(k => k.workroom === room.id))
      return { declined: "finish or withdraw the current close request before switching tickets" }
    const by = byOf(ctx.actor, ctx)
    if (!by) return { declined: "the workroom of the AI is not there" }
    const row = startRow({ id: ctx.newId(), ticket: now.id, at: ctx.now, by }, room.id, true, now, now)
    return { next: now, others: [currentWorkSet(room.id, now.id, work), ...(row ? [row] : [])], result }
  },
})

export const TICKET_LEAVE = kit.defineAction({
  id: "ticket-leave",
  title: "leave ticket",
  aiDescription:
    "Stop working on the ticket named by on.record (the user names the workroom with workroom; an AI leaves it out): when it is your workroom's current ticket, it is not your current ticket any more. Then, of the other tickets assigned to your workroom in working lanes, the only one becomes your current ticket; when there are none or several, your workroom has no current ticket (with several, ask the user which one to work on and start it with ticket-start). With unassign: true, your workroom is also taken off its assignees (do this when you helped on the ticket and your part is done; the lead leaves the ticket to be completed with ticket-complete instead). The ticket stays in its lane. Refused when the ticket is neither your workroom's current ticket nor assigned to it. Returns the workroom's id, whether it was the current ticket (left), whether the workroom was taken off the assignees (unassigned), and when it left: the workroom's current ticket now (current, or none) and, when it is none, the ids of the other tickets assigned to it in working lanes (waiting, newest first).",
  target: TICKET.id,
  writes: [CURRENT_WORK.id, HISTORY_SUBJECT],
  // 抜けたあとの次を選ぶのに、担当のいるチケットと全部のプロジェクトも読む
  reads: (_args, actor) => [...readsFor(actor), READS_ASSIGNED_TICKETS, READS_PROJECTS],
  args: zod.strictObject({ workroom: WORKROOM_ARG, unassign: zod.boolean().optional() }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the ticket to leave with on.record" }
    const room = workroomFor(ctx.actor, args.workroom, ctx)
    if ("declined" in room) return room
    const works = currentWorksOf(ctx)
    const left = works.some(w => w.id === room.id && w.ticket === now.id)
    const assigned = now.assignees.includes(room.id)
    if (!left && !assigned)
      return { declined: "the ticket is not the workroom's current ticket and not assigned to it" }
    const unassigned = args.unassign === true && assigned
    const next: WholeTicket = unassigned
      ? { ...now, assignees: now.assignees.filter(w => w !== room.id), updatedAt: ctx.now }
      : now
    // 抜けたら、このチケットを除いて、担当で作業中のレーンにある物が 1 枚ならそれを、ほかは none をカレントワークにする
    const open = openTicketsIn(ctx.records)
    const current = left ? nextWorkOf(room.id, open.tickets, open.projectOf, [now.id]) : undefined
    const waiting =
      current === NO_TICKET ? workingTicketsOf(room.id, open.tickets, open.projectOf, [now.id]).map(t => t.id) : []
    const others =
      current === undefined
        ? []
        : [
            currentWorkSet(
              room.id,
              current,
              works.find(w => w.id === room.id),
            ),
          ]
    const by = byOf(ctx.actor, ctx)
    if (!by) return { declined: "the workroom of the AI is not there" }
    const row = leaveRow({ id: ctx.newId(), ticket: now.id, at: ctx.now, by }, room.id, left, unassigned)
    const writes = row ? [...others, row] : others
    return {
      next,
      ...(writes.length > 0 ? { others: writes } : {}),
      result: {
        workroom: room.id,
        left,
        unassigned,
        ...(current === undefined ? {} : { current }),
        ...(waiting.length > 0 ? { waiting } : {}),
      },
    }
  },
})
