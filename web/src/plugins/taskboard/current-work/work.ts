// カレントワーク: ワークルームが今やっているチケット 1 つ、または無し（none）。ワークルームごとに 1 件のレコードで、id はワークルームの id（1 ワークルーム 1 件を形で決める）。
// カレントチケットは、カレントワークが指すチケットのうち、そのワークルームを担当に持ち、始めた作業の続いているレーン（inOngoingLane）にある物（staysCurrent の 1 つの判定）。
// 自動でカレントチケットになれるのは作業中のレーンだけ（canBecomeCurrent）。ticket-switch では進んだ先のレーンにも戻れる（staysCurrent）。
// レコードが古くなっても（作業中のレーンを替えた・ワークルームを消したなど）、読む側がこの判定で外すので、見せる物は食い違わない。
// チケットとプロジェクトが変わったら、フォローステップ（follow.ts）が、それを指すカレントワークを同じトランザクションで直す

import { z } from "zod"
import type { ActionContext, RecordRead } from "../../../plugin-api"
import { idInText, NO_RECORD, parsedRecord, REMOVED } from "../../../plugin-api"
import { AFTER_SWITCH, type AfterSwitch, recordIn } from "../../base"
import { WORKROOM_SUBJECT } from "../by"
import { kit } from "../kit"
import { PROJECT, type Project } from "../project"
import { inDoneLane, inOngoingLane, inWorkingLane, UNSORTED } from "../project/project"
import type { TicketLike } from "../ticket/current"
import { ticketLabel } from "../ticket/label"
import { TICKET, type Ticket } from "../ticket/ticket"

// カレントワークの種類の id（定義 CURRENT_WORK の workroomWork が、定義より先に使う）と、無いことを表す値
const CURRENT_WORK_ID = kit.name("current-work")
export const NO_TICKET = "none"

// チケット ticket が、ワークルーム workroom のカレントチケットに新しくなれるか: 担当に入っていて、プロジェクトの作業中のレーンにある
export const canBecomeCurrent = (ticket: TicketLike, workroom: string, project: Project | typeof NO_RECORD): boolean =>
  project !== NO_RECORD && ticket.assignees.includes(workroom) && inWorkingLane(project, ticket.lane)

// チケット ticket が、カレントワーク work（id はワークルームの id）のカレントチケットか: work が指していて、担当に入っていて、始めた作業の続いているレーンにある
export const staysCurrent = (
  work: { id: string; ticket: string },
  ticket: TicketLike & { id: string },
  project: Project | typeof NO_RECORD,
): boolean =>
  work.ticket === ticket.id &&
  project !== NO_RECORD &&
  ticket.assignees.includes(work.id) &&
  inOngoingLane(project, ticket.lane)

// 担当のいるチケット（完了したチケットは担当を持たないので、まだ終わっていない物だけ）と、全部のプロジェクト。
// カレントチケットが終わったときに、そのワークルームの次を選ぶのに読む
const ASSIGNED = [{ key: "assigned", gt: 0 }] as const
export const READS_ASSIGNED_TICKETS: RecordRead = { subject: TICKET.id, where: ASSIGNED }
export const READS_PROJECTS: RecordRead = { subject: PROJECT.id, where: [] }

// ワークルーム workroom がカレントチケットにできる、担当で作業中のレーンにあるチケット（except の id を除く）。更新の新しい順、次に番号
export function workingTicketsOf<T extends TicketLike & { id: string }>(
  workroom: string,
  tickets: readonly T[],
  projectOf: (id: string) => Project | typeof NO_RECORD,
  except: readonly string[] = [],
): T[] {
  return tickets
    .filter(t => !except.includes(t.id) && canBecomeCurrent(t, workroom, projectOf(t.project)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.number - b.number)
}

// カレントチケットが終わったワークルーム workroom の次のカレントワーク: 担当で作業中のレーンにあるチケット（except を除く）が 1 枚ならそれ、
// 0 枚か 2 枚以上なら none（2 枚以上なら、どれにするかを利用者に聞くよう常駐メッセージが知らせる。notices.ts）
export function nextWorkOf(
  workroom: string,
  tickets: readonly (TicketLike & { id: string })[],
  projectOf: (id: string) => Project | typeof NO_RECORD,
  except: readonly string[] = [],
): string {
  const left = workingTicketsOf(workroom, tickets, projectOf, except)
  return left.length === 1 && left[0] ? left[0].id : NO_TICKET
}

// チケット ticket の番号の見せ方（プロジェクトが読めなければプレフィクス無し）と名前（AI に見せる文の中）
export const ticketText = (ticket: TicketLike & { id: string; name: string }, project: Project | typeof NO_RECORD) =>
  `${ticketLabel(project === NO_RECORD ? "" : project.prefix, ticket.number)} "${ticket.name}" (${idInText(ticket.id)})`

// カレントチケットの無いワークルーム workroom の AI に、担当で作業中のレーンにあるチケット（except を除く）を並べ、どれにするかを利用者に聞くように言う文（無ければ空）。
// 常駐メッセージ（notices.ts）と、参加の文・作業机（aiWorkroomIdle）に出す
function waitingLineOf(
  workroom: string,
  tickets: readonly (TicketLike & { id: string; name: string })[],
  projectOf: (id: string) => Project | typeof NO_RECORD,
  except: readonly string[] = [],
): string {
  const waiting = workingTicketsOf(workroom, tickets, projectOf, except)
  if (waiting.length === 0) return ""
  const list = waiting.map(t => ticketText(t, projectOf(t.project))).join(", ")
  return `These tickets assigned to your workroom are in working lanes: ${list}. Ask the user which one to work on, and start it with ticket-start.`
}

// 読んだ物（READS_ASSIGNED_TICKETS と READS_PROJECTS）の、チケットの並びとプロジェクトの引き方
export function openTicketsIn(records: ActionContext["records"]): {
  tickets: Ticket[]
  projectOf: (id: string) => Project | typeof NO_RECORD
} {
  const tickets = Object.values(records?.[TICKET.id] ?? {}).flatMap(r => {
    const t = TICKET.record.safeParse(r)
    return t.success ? [t.data] : []
  })
  const projects = records?.[PROJECT.id] ?? {}
  return { tickets, projectOf: id => parsedRecord(PROJECT, projects[id]) }
}

// カレントワークのレコードの形（定義 CURRENT_WORK の record。定義より先に使う）
type WorkRecord = { id: string; ticket: string; afterSwitch?: AfterSwitch; waitTickets?: string[] }

// カレントワーク work を書く、others の 1 件
export const currentWorkWrite = (work: WorkRecord) => ({ subject: CURRENT_WORK_ID, id: work.id, record: work })

// ワークルーム workroom の待機指定を waitTickets にしたカレントワーク（前のレコード prev の、今の作業と afterSwitch はそのまま。無ければ none）
export function withWaitTickets(
  workroom: string,
  prev: WorkRecord | undefined,
  waitTickets: readonly string[],
): WorkRecord {
  const { waitTickets: _, ...kept } = prev ?? { id: workroom, ticket: NO_TICKET }
  return { ...kept, ...(waitTickets.length > 0 ? { waitTickets: [...waitTickets] } : {}) }
}

// ワークルーム workroom のカレントワーク（前のレコード prev）を ticket（チケットの id か none）に替えた物。
// チケットに替えたら、そのチケットに待機指定があれば待ち（wait）、無ければ始める（start）。使った待機指定は消す
export function switchedWork(workroom: string, ticket: string, prev: WorkRecord | undefined): WorkRecord {
  const waits = prev?.waitTickets ?? []
  const left = waits.filter(t => t !== ticket)
  return {
    id: workroom,
    ticket,
    ...(ticket === NO_TICKET ? {} : { afterSwitch: waits.includes(ticket) ? "wait" : "start" }),
    ...(left.length > 0 ? { waitTickets: left } : {}),
  }
}

// ワークルーム workroom のカレントワーク（前のレコード prev）を ticket に替える、others の 1 件
export const currentWorkSet = (workroom: string, ticket: string, prev: WorkRecord | undefined) =>
  currentWorkWrite(switchedWork(workroom, ticket, prev))

// プロジェクトが before から after に変わったとき（作業中のレーンか完了のレーンを替えた、レーンを並べ替えた・消した）の、カレントワークの直し（others）。
// tickets はそのプロジェクトのチケット、works は読んだカレントワーク、open は担当のいるチケット全部とプロジェクトの引き方（openTicketsIn）。
// - このプロジェクトのチケットを指すカレントワークのうち、カレントチケットでなくなった物を、nextWorkOf で選び直す
//   （担当で作業中のレーンにある物が 1 枚ならそれ、0 枚か 2 枚以上なら none）
// - このプロジェクトのチケットが新しくカレントチケットになれたワークルームで、カレントワークが none（になった物も含む）の物は、
//   そのチケットにする（更新の新しい順で先の 1 枚。チケットが担当に入る・作業中のレーンに入るときと同じ）
export function currentWorkOnLanes(
  before: Project,
  after: Project,
  tickets: readonly (TicketLike & { id: string })[],
  works: readonly WorkRecord[],
  open: { tickets: readonly (TicketLike & { id: string })[]; projectOf: (id: string) => Project | typeof NO_RECORD },
): ReturnType<typeof currentWorkSet>[] {
  const byId = new Map(tickets.map(t => [t.id, t]))
  const prev = new Map(works.map(w => [w.id, w]))
  const now = new Map(works.map(w => [w.id, w.ticket]))
  const was = new Map(now)
  for (const w of works) {
    const t = byId.get(w.ticket)
    if (t && !staysCurrent(w, t, after)) now.set(w.id, nextWorkOf(w.id, open.tickets, open.projectOf))
  }
  const newest = [...tickets].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.number - b.number)
  for (const t of newest)
    for (const room of t.assignees) {
      if (!canBecomeCurrent(t, room, after) || canBecomeCurrent(t, room, before)) continue
      if ((now.get(room) ?? NO_TICKET) !== NO_TICKET) continue
      now.set(room, t.id)
    }
  return [...now].flatMap(([room, ticket]) =>
    (was.get(room) ?? NO_TICKET) === ticket ? [] : [currentWorkSet(room, ticket, prev.get(room))],
  )
}

const CURRENT_WORK_RECORD = z
  .strictObject({
    id: z.string().min(1),
    ticket: z.string().min(1), // チケットの id か none
    // そのチケットになったあと始めるか待つか（ticket が none でなければある。待機指定があったら wait、無ければ start）
    afterSwitch: z.enum(AFTER_SWITCH).optional(),
    // 待機指定: このワークルームのカレントワークになったら待つチケットの id（なったときに使って消す。担当から外れたら消す）
    waitTickets: z.array(z.string().min(1)).min(1).optional(),
  })
  .refine(w => (w.ticket === NO_TICKET) === (w.afterSwitch === undefined))

export const CURRENT_WORK = kit.defineSubject({
  id: "current-work",
  shownToVisitors: true,
  title: "current work",
  aiDescription: `The current work of a workroom (the record's id is the workroom's id): ticket is the ticket the workroom is working on now, or none. Its current ticket is that ticket while the workroom is one of its assignees and it is in the working lane of its project or in a lane after it, before the done lane (every lane after the working lane when the done lane is not after it; never the unsorted row): moved on to such a lane, work that was started stays current, until ticket-leave, or ticket-start or ticket-switch of another ticket. It is filled when a ticket that a workroom with no current work is assigned to comes into the working lane (or the workroom is assigned to a ticket in the working lane), changed without changing assignments or lanes with ${kit.name("ticket-switch")}, or started with ${kit.name("ticket-start")}. When the current ticket ends (ticket-leave, the ticket is completed or removed, or leaves those lanes, also when the lanes of the project are changed, or the workroom is taken off its assignees), the only other ticket assigned to the workroom in working lanes becomes its current ticket; with none or several, it is none (with several, the workroom's AI is told them, and asks the user which one to start with ${kit.name("ticket-start")}). When another lane becomes the working lane, a workroom with no current work that is assigned to a ticket in that lane gets that ticket (the most recently updated one). waitTickets (the waiting marks, set with waitingAssignees of ${kit.name("ticket-add")} or ${kit.name("ticket-update")}) are the tickets the workroom's AI is to wait with: when one of them becomes its current ticket, in whatever way, afterSwitch is wait (its AI waits for the user's instructions, also after its conversation is cleared) and the mark goes; otherwise afterSwitch is start (its AI starts it without waiting). afterSwitch is there while ticket is not none. A mark also goes when the workroom leaves the ticket's assignees or the ticket is removed.`,
  record: CURRENT_WORK_RECORD,
  // ワークルームが消えたら、同じ書き込みでそのカレントワークを消す（消えた先の片付け）
  boundRecords: [{ subject: WORKROOM_SUBJECT, reads: gone => ({ id: gone }), without: () => REMOVED }],
  // 今の作業のチケットと、待機指定のチケット
  refers: w =>
    [...(w.ticket === NO_TICKET ? [] : [w.ticket]), ...(w.waitTickets ?? [])].map(id => ({ subject: TICKET.id, id })),
  keys: {
    ticket: { type: "text", of: w => w.ticket },
  },
  aiBrief: w => w.ticket,
  workroomWorkReads: [CURRENT_WORK_ID, TICKET.id, PROJECT.id],
  aiWorkroomIdleReads: [TICKET.id, PROJECT.id],
  workroomWorkSubjects: [TICKET.id],
  // 参加者リストの並びとセッション名・作業の資料のブック: カレントチケットがあれば作業中で、レコードはチケット（名前はチケットの定義の workRecordName）
  workroomWork: (workroom, read) => {
    const work = recordIn(read, { id: CURRENT_WORK_ID, record: CURRENT_WORK_RECORD }, workroom)
    const current = currentTicketOf(
      workroom,
      work,
      id => recordIn(read, TICKET, id),
      id => recordIn(read, PROJECT, id),
    )
    if (current === NO_RECORD) return { kind: "idle" }
    return {
      kind: "working",
      key: { subject: TICKET.id, id: current.ticket.id },
      afterSwitch: work === NO_RECORD ? "start" : (work.afterSwitch ?? "start"), // カレントチケットがあれば、レコードは none でないので afterSwitch を持つ
    }
  },
  // カレントチケットでなくなったチケットの今: 消した、完了した、担当から外れた、作業中のレーンに無い、まだカレントチケットになれる、の先に当たる物
  aiFormerWorkReads: [TICKET.id, PROJECT.id],
  aiFormerWork: (key, workroom, called, read) => {
    const ticket = recordIn(read, TICKET, key.id)
    if (ticket === NO_RECORD) return "was removed."
    const project = recordIn(read, PROJECT, ticket.project)
    if (project !== NO_RECORD && inDoneLane(project, ticket.lane)) return "is completed (it is in the done lane)."
    if (!ticket.assignees.includes(workroom)) return `is not completed: ${called} is no longer its assignee.`
    if (project === NO_RECORD) return "is not completed: its project was removed."
    if (!inWorkingLane(project, ticket.lane))
      return `is not completed: it is in ${laneText(project, ticket.lane)}, which is not the working lane.`
    return `is not completed: it is still assigned to ${called} in the working lane.`
  },
  // カレントチケットの無いワークルームの AI に、担当で作業中のレーンにあるチケットが残っていれば、それを知らせる
  aiWorkroomIdle: (workroom, read) => {
    const tickets = read.find(TICKET.id, ASSIGNED).flatMap(r => {
      const t = parsedRecord(TICKET, r)
      return t === NO_RECORD ? [] : [t]
    })
    return waitingLineOf(workroom, tickets, id => recordIn(read, PROJECT, id)) || undefined
  },
})

export type CurrentWork = z.output<typeof CURRENT_WORK.record>

// プロジェクト project のレーン lane を AI に見せる言い方（名前と id。未分類の行ならそう言う）
function laneText(project: Project, lane: string): string {
  if (lane === UNSORTED) return "the unsorted row"
  const found = project.lanes.find(l => l.kind === "lane" && l.id === lane)
  return found?.kind === "lane" ? `lane "${found.name}" (${lane})` : `lane ${lane}`
}

// ワークルーム workroom のカレントチケット（無ければ NO_RECORD）。work はそのワークルームのカレントワーク（無ければ NO_RECORD）、ticketOf と projectOf はチケットとプロジェクトを id で引く
export function currentTicketOf<T extends TicketLike & { id: string }>(
  workroom: string,
  work: { ticket: string } | typeof NO_RECORD,
  ticketOf: (id: string) => T | typeof NO_RECORD,
  projectOf: (id: string) => Project | typeof NO_RECORD,
): { ticket: T; project: Project } | typeof NO_RECORD {
  if (work === NO_RECORD || work.ticket === NO_TICKET) return NO_RECORD
  const ticket = ticketOf(work.ticket)
  if (ticket === NO_RECORD) return NO_RECORD
  const project = projectOf(ticket.project)
  return project !== NO_RECORD && staysCurrent({ id: workroom, ticket: work.ticket }, ticket, project)
    ? { ticket, project }
    : NO_RECORD
}

// カレントワークを直すアクションが読む物: 全部のカレントワーク（ワークルームごとに 1 件なので少ない）
export const READS_CURRENT_WORK: RecordRead = { subject: CURRENT_WORK.id, where: [] }

// アクションが読んだカレントワーク（READS_CURRENT_WORK を読んだ文脈）
export const currentWorksOf = (ctx: Pick<ActionContext, "records">): CurrentWork[] =>
  Object.values(ctx.records?.[CURRENT_WORK.id] ?? {}).flatMap(r => {
    const work = CURRENT_WORK.record.safeParse(r)
    return work.success ? [work.data] : []
  })

// チケットが before（作る前は none）から after（消したら removed）に変わったときの、カレントワークの直し（others）。
// project はチケットのプロジェクト、works は読んだカレントワーク、open は担当のいるチケット全部とプロジェクトの引き方（openTicketsIn。カレントチケットでなくなり得る変わりのときだけ読む）。
// - そのチケットを指すカレントワークのうち、カレントチケットでなくなったワークルームの物を、nextWorkOf で選び直す（このチケットを除いて、
//   担当で作業中のレーンにある物が 1 枚ならそれ、0 枚か 2 枚以上なら none）
// - 新しくカレントチケットになれたワークルーム（担当に入った・作業中のレーンに入った）で、カレントワークが none の物は、このチケットにする。
//   ほかのチケットを指したまま古くなったカレントワーク（作業中のレーンを替えたなど）は、ここでは埋めない（そのチケットを読まないため）
// - 担当から外れたワークルーム（チケットを消したら担当だった全部）の待機指定から、このチケットを消す。
// 同じワークルームを 2 度書かないよう、ワークルームごとに 1 件へ畳んで返す
export function currentWorkChanges(
  before: Ticket | typeof NO_RECORD,
  after: Ticket | typeof REMOVED,
  project: Project | typeof NO_RECORD,
  works: readonly CurrentWork[],
  open?: { tickets: readonly (TicketLike & { id: string })[]; projectOf: (id: string) => Project | typeof NO_RECORD },
): ReturnType<typeof currentWorkSet>[] {
  const id = before === NO_RECORD ? (after === REMOVED ? undefined : after.id) : before.id
  if (id === undefined) return []
  const can = (t: Ticket | typeof NO_RECORD | typeof REMOVED, w: string) =>
    t !== NO_RECORD && t !== REMOVED && canBecomeCurrent(t, w, project)
  const byRoom = new Map(works.map(w => [w.id, w]))
  const next = new Map<string, WorkRecord>()
  const of = (room: string) => next.get(room) ?? byRoom.get(room)
  const left =
    before === NO_RECORD ? [] : before.assignees.filter(w => after === REMOVED || !after.assignees.includes(w))
  for (const room of left) {
    const waits = of(room)?.waitTickets
    if (waits?.includes(id))
      next.set(
        room,
        withWaitTickets(
          room,
          of(room),
          waits.filter(t => t !== id),
        ),
      )
  }
  for (const w of works.filter(w => w.ticket === id && (after === REMOVED || !staysCurrent(w, after, project))))
    next.set(
      w.id,
      switchedWork(w.id, open ? nextWorkOf(w.id, open.tickets, open.projectOf, [id]) : NO_TICKET, of(w.id)),
    )
  if (after !== REMOVED)
    for (const room of after.assignees)
      if (can(after, room) && !can(before, room) && (byRoom.get(room)?.ticket ?? NO_TICKET) === NO_TICKET)
        next.set(room, switchedWork(room, id, of(room)))
  return [...next.values()].map(currentWorkWrite)
}
