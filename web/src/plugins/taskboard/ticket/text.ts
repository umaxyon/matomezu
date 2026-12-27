// AI に見せる文の中で、チケットを指す形
import { idInText, NO_RECORD } from "../../../plugin-api"
import type { Project } from "../project"
import { ticketLabel } from "./label"

// 番号 "名前"（プロジェクトが読めなければプレフィクス無し）。id を引けないほかのホストへの文は、これだけで指す
export const ticketTitle = (
  ticket: { number: number; name: string },
  project: Pick<Project, "prefix"> | typeof NO_RECORD,
): string => `${ticketLabel(project === NO_RECORD ? "" : project.prefix, ticket.number)} "${ticket.name}"`

// 番号 "名前" (id)
export const ticketText = (
  ticket: { id: string; number: number; name: string },
  project: Pick<Project, "prefix"> | typeof NO_RECORD,
): string => `${ticketTitle(ticket, project)} (${idInText(ticket.id)})`
