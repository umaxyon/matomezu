// チケットの担当のワークルーム（チケットの並びのまま。workrooms に無い物は飛ばす）
import type { Ticket } from "./ticket"

export const assigneesOf = <W extends { id: string }>(ticket: Ticket, workrooms: readonly W[]): W[] =>
  ticket.assignees.flatMap(id => workrooms.find(w => w.id === id) ?? [])
