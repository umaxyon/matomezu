// ワークルームのカレントチケット（判定は current-work の currentTicketOf）と、担当に入っているがカレントチケットでないチケット（担当に入っていて完了していない、カレントチケットでない物。更新の新しい順）
import { useMemo } from "react"
import { NO_RECORD } from "../../../plugin-api"
import { useRecord, useRecords } from "../../../plugin-api/ui"
import { CURRENT_WORK, currentTicketOf, isCurrentFor } from "../current-work"
import { inDoneLane, PROJECT, type Project } from "../project"
import type { Ticket } from "../ticket"
import { TICKET } from "../ticket"
import type { CurrentTicket } from "../ticket/current"

export interface WorkroomTickets {
  current: CurrentTicket<Ticket> | undefined
  assigned: readonly CurrentTicket<Ticket>[]
}

export function useCurrentTickets(workroom: string): WorkroomTickets {
  const work = useRecord(CURRENT_WORK.id, workroom)
  const tickets = useRecords(TICKET.id, { where: [{ key: "assigned", gt: 0 }] })
  const projects = useRecords(PROJECT.id, { where: [] })
  return useMemo(() => {
    const projectOf = (id: string) => projects.find(p => p.id === id) ?? NO_RECORD
    const current = currentTicketOf(workroom, work, id => tickets.find(t => t.id === id) ?? NO_RECORD, projectOf)
    const assigned = tickets
      .flatMap(ticket => {
        const project = projectOf(ticket.project)
        if (project === NO_RECORD || !ticket.assignees.includes(workroom) || inDoneLane(project, ticket.lane)) return []
        return current !== NO_RECORD && ticket.id === current.ticket.id ? [] : [{ ticket, project }]
      })
      .sort((a, b) => b.ticket.updatedAt.localeCompare(a.ticket.updatedAt) || a.ticket.number - b.ticket.number)
    return { current: current === NO_RECORD ? undefined : current, assigned }
  }, [workroom, work, tickets, projects])
}

// チケット ticket をカレントチケットにしているワークルームの id（チケットカードの鳥をはっきり出す物）
export function useWorkingOn(ticket: Ticket): ReadonlySet<string> {
  const works = useRecords(CURRENT_WORK.id, { where: [{ key: "ticket", eq: ticket.id }] })
  const project = useRecord(PROJECT.id, ticket.project)
  return useMemo(
    () => new Set(works.filter(w => isCurrentFor(ticket, w.id, project)).map(w => w.id)),
    [works, ticket, project],
  )
}

const NOT_WORKING: ReadonlySet<string> = new Set()

// プロジェクト project のチケットごとに、useWorkingOn と同じワークルームの id を引く関数（チケットの数だけカードを持つレーンが 1 度だけ読み、カードに渡す）。
// 同じチケットのレコードには同じ集まりを返す（カードが、渡す値が同じなら描き直さないため）
export function useWorkingOf(project: Project): (ticket: Ticket) => ReadonlySet<string> {
  const works = useRecords(CURRENT_WORK.id, { where: [] })
  return useMemo(() => {
    const byTicket = new Map<string, (typeof works)[number][]>()
    for (const w of works) {
      const same = byTicket.get(w.ticket)
      if (same) same.push(w)
      else byTicket.set(w.ticket, [w])
    }
    const known = new WeakMap<Ticket, ReadonlySet<string>>()
    return ticket => {
      const kept = known.get(ticket)
      if (kept) return kept
      const ids = (byTicket.get(ticket.id) ?? []).filter(w => isCurrentFor(ticket, w.id, project)).map(w => w.id)
      const set = ids.length > 0 ? new Set(ids) : NOT_WORKING
      known.set(ticket, set)
      return set
    }
  }, [works, project])
}
