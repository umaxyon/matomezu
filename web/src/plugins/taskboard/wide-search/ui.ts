// 横断検索（タスクボード側）の見た目: 「チケット」のモードと、チケット・チケット履歴のレコードの開き方（横断検索の当たりと、作業のレコードへのリンクが引く）

import { useRecords } from "../../../plugin-api/ui"
import {
  defineRecordOpener,
  defineWideSearchMode,
  NO_RECORD_PARENT,
  type RecordOpened,
  type RecordRef,
} from "../../base/ui"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { TICKET } from "../ticket"
import { ticketLabel } from "../ticket/label"
import { HISTORY } from "../ticket-history"
import { useOpenTicket } from "../ticket-screen/useOpenTicket"
import { TicketMode } from "./TicketMode"

export const TICKET_MODE = defineWideSearchMode({
  id: kit.name("wide-search-ticket"),
  title: kit.message("Tickets"),
  view: TicketMode,
})

// チケットスクリーンでチケットを開く関数を返すフック（開くレコードがチケット履歴なら、その親のチケット）。開き方は useOpenTicket の hit
const useOpenHit = (ticketOf: (ref: RecordRef) => string | undefined) => {
  const opener = useOpenTicket()
  return (ref: RecordRef): RecordOpened => {
    const ticket = ticketOf(ref)
    return ticket === undefined ? "opened" : opener.hit(ticket)
  }
}

// レコードの名前: チケット（チケット履歴は親のチケット）の「番号の見せ方 名前」。画面の持つチケットとプロジェクトから作る（無ければ引いた側の持つ名前）
const useTicketLabel = (ticketOf: (ref: RecordRef) => string | undefined) => {
  const tickets = useRecords(TICKET.id, { where: [] })
  const projects = useRecords(PROJECT.id, { where: [] })
  return (ref: RecordRef) => {
    const ticket = tickets.find(t => t.id === ticketOf(ref))
    if (ticket === undefined) return undefined
    const project = projects.find(p => p.id === ticket.project)
    return `${ticketLabel(project?.prefix ?? "", ticket.number)} ${ticket.name}`
  }
}

export const TICKET_OPENER = defineRecordOpener({
  id: kit.name("wide-search-open-ticket"),
  kind: TICKET.id,
  useOpen: () => useOpenHit(ref => ref.id),
  useLabel: () => useTicketLabel(ref => ref.id),
})

export const HISTORY_OPENER = defineRecordOpener({
  id: kit.name("wide-search-open-history"),
  kind: HISTORY.id,
  useOpen: () => useOpenHit(ref => (ref.of === NO_RECORD_PARENT ? undefined : ref.of.id)),
  useLabel: () => useTicketLabel(ref => (ref.of === NO_RECORD_PARENT ? undefined : ref.of.id)),
})
