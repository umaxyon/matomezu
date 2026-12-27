// チケットの担当の変わりを、ワークルームの AI に常駐メッセージで知らせるフォローステップ（何も書かない）。誰が変えても同じに知らせる
// （行った AI のワークルームには常駐が送らず、AI のいないワークルームにも送らない）。
// 担当に入ったワークルームと外れたワークルームへ、入ったときは前からの担当へも、どちらも管理者へも。1 つのワークルームへは 1 通にまとめる。
// 入って今の作業になるワークルームのことは、本人にも管理者にも送らない（作業が替わった知らせを base が両方へ送る）。完了のレーンに入って担当を外したとき（完了は管理者へ別に知らせる）と、
// チケットを消したときは知らせない
import { type FollowStepDef, NO_RECORD, NO_WORKROOM, REMOVED } from "../../../plugin-api"
import { adminWorkroom, READS_ADMIN, READS_WORKROOM_KEYS, recordIn } from "../../base"
import { workroomsOf } from "../by"
import { inWorkingLane, isTrialProject, PROJECT } from "../project"
import { ticketText } from "../ticket/text"
import { TICKET, type Ticket } from "../ticket/ticket"
import { currentWorksOf, NO_TICKET, READS_CURRENT_WORK } from "./work"

export const NOTICE_ASSIGNEES: FollowStepDef<typeof TICKET.id> = {
  watches: TICKET.id,
  writes: [],
  reads: change =>
    change.after === REMOVED || !assigneesChanged(change.before, change.after)
      ? []
      : [{ subject: PROJECT.id, id: change.after.project }, READS_ADMIN, READS_WORKROOM_KEYS, READS_CURRENT_WORK],
  follow: (change, ctx) => {
    const { before, after } = change
    if (after === REMOVED || !assigneesChanged(before, after)) return {}
    if (after.completedAt !== undefined && (before === NO_RECORD || before.completedAt === undefined)) return {}
    const was = before === NO_RECORD ? [] : before.assignees
    const added = after.assignees.filter(w => !was.includes(w))
    const removed = was.filter(w => !after.assignees.includes(w))
    const kept = after.assignees.filter(w => was.includes(w))
    const project = recordIn(ctx, PROJECT, after.project)
    const ticket = ticketText(after, project)
    const rooms = workroomsOf(ctx)
    const nameOf = (w: string) => rooms.find(r => r.id === w)?.name ?? w
    const works = currentWorksOf(ctx)
    // 担当に入って、今の作業がこのチケットになる（なった）ワークルーム: 作業中のレーンにあり、今の作業が無いかこのチケット
    const becomesCurrent = (w: string) => {
      const work = works.find(c => c.id === w)?.ticket ?? NO_TICKET
      return project !== NO_RECORD && inWorkingLane(project, after.lane) && (work === NO_TICKET || work === after.id)
    }
    // 試験用プロジェクトのチケットの事は、管理者に知らせない
    const admin = isTrialProject(project) ? NO_WORKROOM : adminWorkroom(ctx)
    const lines = new Map<string, string[]>()
    const tell = (w: string, text: string) => lines.set(w, [...(lines.get(w) ?? []), text])
    // 今の作業になるワークルームは、作業が替わった知らせが本人と管理者へ届くので、どちらへも送らない
    const assigned = added.filter(w => !becomesCurrent(w))
    for (const w of assigned)
      tell(w, `Your workroom was assigned to the ticket ${ticket}${after.assignees[0] === w ? " as its lead" : ""}.`)
    // 外れて今の作業でなくなるワークルームも同じ（読む今の作業は、フォローステップ FOLLOW_TICKETS が直す前の物。notices.test.ts が見張る）
    const released = removed.filter(w => works.find(c => c.id === w)?.ticket !== after.id)
    for (const w of released) tell(w, `Your workroom was taken off the assignees of the ticket ${ticket}.`)
    if (added.length > 0)
      for (const w of kept)
        if (w !== admin)
          tell(w, `Another workroom (${added.map(nameOf).join(", ")}) was assigned to your ticket ${ticket}.`)
    const others = (ws: readonly string[]) => ws.filter(w => w !== admin).map(nameOf)
    if (admin !== NO_WORKROOM && others(assigned).length > 0)
      tell(admin, `${others(assigned).join(", ")} ${verb(others(assigned))} assigned to the ticket ${ticket}.`)
    if (admin !== NO_WORKROOM && others(released).length > 0)
      tell(
        admin,
        `${others(released).join(", ")} ${verb(others(released))} taken off the assignees of the ticket ${ticket}.`,
      )
    return { hostMessages: [...lines].map(([workroom, texts]) => ({ workroom, text: texts.join("\n") })) }
  },
}

const verb = (names: readonly string[]) => (names.length === 1 ? "was" : "were")

// 担当の並びの中身が変わったか（作ったときは、担当がいれば変わった）
function assigneesChanged(before: Ticket | typeof NO_RECORD, after: Ticket): boolean {
  if (before === NO_RECORD) return after.assignees.length > 0
  return (
    before.assignees.some(w => !after.assignees.includes(w)) || after.assignees.some(w => !before.assignees.includes(w))
  )
}
