// チュートリアルのツアー用データ: 空のプロジェクトと、練習用の AI が利用者の頼みから作ったことにするチケット 1 枚。
// base がツアーの間に、窓の中だけの書き込みで行う
import { z } from "zod"
import { NO_RECORD, type RecordRead } from "../../../plugin-api"
import { lastMade, NOT_MADE, TourAISchema, TourDataArgsSchema, WORKROOM } from "../../base"
import { byRoom, readRecord, WORKROOM_SUBJECT } from "../by"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { UNSORTED } from "../project/project"
import { sayIn } from "../project/template"
import { newTicket } from "../ticket/actions"
import { laneForNewAssignees } from "../ticket/assignment"
import { TICKET } from "../ticket/ticket"
import { HISTORY_SUBJECT, startRow } from "../ticket-history/rows"
import { newTourProject, READS_TOUR_PROJECT } from "./data"

// 練習用のプロジェクトを作ったアクションが返す物
export const PracticeProjectSchema = z.object({ project: z.string().min(1) })

// 練習用のチケットを作ったアクションが返す物
const PracticeTicketSchema = z.object({ ticket: z.string().min(1) })

export const TOUR_PRACTICE_PROJECT_MAKE = kit.defineAction({
  id: "tour-practice-project-make",
  title: "Make the practice project",
  aiDescription:
    "Make the empty project the user practices in during a usage tour. matomezu does it in the window only, and it is gone when the tour ends.",
  target: PROJECT.id,
  userOnly: true,
  windowOnly: true,
  reads: () => READS_TOUR_PROJECT,
  args: TourDataArgsSchema,
  run: (now, _args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this makes a new project: leave on out" }
    const project = newTourProject(ctx, kit.message("Practice project"))
    if ("declined" in project) return project
    return { next: project, result: { project: project.id } }
  },
})

export const TOUR_PRACTICE_TICKET_MAKE = kit.defineAction({
  id: "tour-practice-ticket-make",
  title: "Make the practice ticket",
  aiDescription:
    "Make the ticket the practice AI of a usage tour writes from what the user asked, in the practice project. matomezu does it in the window only, and it is gone when the tour ends.",
  target: TICKET.id,
  userOnly: true,
  windowOnly: true,
  writes: [HISTORY_SUBJECT],
  reads: ({ made }): RecordRead[] => {
    const ai = lastMade(made, TourAISchema)
    const its = lastMade(made, PracticeProjectSchema)
    const reads: RecordRead[] = []
    if (ai !== NOT_MADE) reads.push({ subject: WORKROOM_SUBJECT, id: ai.workroom })
    if (its !== NOT_MADE) reads.push({ subject: PROJECT.id, id: its.project })
    return reads
  },
  args: TourDataArgsSchema,
  run: (now, { made }, ctx) => {
    if (now !== NO_RECORD) return { declined: "this makes a new ticket: leave on out" }
    const ai = lastMade(made, TourAISchema)
    const its = lastMade(made, PracticeProjectSchema)
    if (ai === NOT_MADE || its === NOT_MADE) return { declined: "the tour has made no practice AI or no project yet" }
    const room = readRecord(ctx, WORKROOM, ai.workroom)
    const project = readRecord(ctx, PROJECT, its.project)
    if (room === NO_RECORD || project === NO_RECORD)
      return { declined: "the practice AI or the practice project is not there" }
    if (!ctx.number) return { declined: "no ticket number is given to this action" }
    const say = sayIn(ctx.catalog.messages, ctx.lang)
    const { ticket, created } = newTicket(ctx, ctx.newId(), {
      project: project.id,
      number: ctx.number(project.id),
      name: say(kit.message("Practice ticket")),
      body: say(kit.message("Practice ticket body")),
      // 未分類のレーンはふだん隠れているので、見える最初のレーンに入れる
      lane: project.lanes.find(l => l.kind === "lane")?.id ?? UNSORTED,
      createdBy: byRoom(room),
    })
    return { next: ticket, others: [created], result: { ticket: ticket.id } }
  },
})

// 練習用の AI が、練習用のチケットに取りかかる。利用者が管理者に頼んだだけでまだ担当がいなければ、担当にして作業中のレーンへ移す。
// 書くのはチケット履歴の取りかかりの行（チケットは、変わるときだけ一緒に直す）
export const TOUR_PRACTICE_TICKET_ASSIGN = kit.defineAction({
  id: "tour-practice-ticket-assign",
  title: "Start the practice ticket",
  aiDescription:
    "Have the practice AI of a usage tour start the practice ticket, as its assignee in the working lane. matomezu does it in the window only, and it is gone when the tour ends.",
  target: HISTORY_SUBJECT,
  userOnly: true,
  windowOnly: true,
  writes: [TICKET.id],
  reads: ({ made }): RecordRead[] => {
    const ai = lastMade(made, TourAISchema)
    const its = lastMade(made, PracticeProjectSchema)
    const on = lastMade(made, PracticeTicketSchema)
    const reads: RecordRead[] = []
    if (ai !== NOT_MADE) reads.push({ subject: WORKROOM.id, id: ai.workroom })
    if (its !== NOT_MADE) reads.push({ subject: PROJECT.id, id: its.project })
    if (on !== NOT_MADE) reads.push({ subject: TICKET.id, id: on.ticket })
    return reads
  },
  args: TourDataArgsSchema,
  run: (now, { made }, ctx) => {
    if (now !== NO_RECORD) return { declined: "this writes a new line of the history: leave on out" }
    const ai = lastMade(made, TourAISchema)
    const its = lastMade(made, PracticeProjectSchema)
    const on = lastMade(made, PracticeTicketSchema)
    if (ai === NOT_MADE || its === NOT_MADE || on === NOT_MADE)
      return { declined: "the tour has made no practice AI or no ticket yet" }
    const room = readRecord(ctx, WORKROOM, ai.workroom)
    const project = readRecord(ctx, PROJECT, its.project)
    const ticket = readRecord(ctx, TICKET, on.ticket)
    if (room === NO_RECORD || project === NO_RECORD || ticket === NO_RECORD)
      return { declined: "the practice AI or the practice ticket is not there" }
    const assigned = ticket.assignees.includes(room.id)
    const assignees = assigned ? ticket.assignees : [...ticket.assignees, room.id]
    const next = {
      ...ticket,
      assignees,
      lane: laneForNewAssignees(project, ticket.lane, ticket.assignees, assignees),
      updatedAt: ctx.now,
    }
    const row = startRow(
      { id: ctx.newId(), ticket: ticket.id, at: ctx.now, by: byRoom(room) },
      room.id,
      true,
      ticket,
      next,
    )
    if (row === null) return { declined: "nothing was started" }
    return {
      next: row.record,
      ...(assigned ? {} : { others: [{ subject: TICKET.id, id: ticket.id, record: next }] }),
      result: { started: ticket.id },
    }
  },
})
