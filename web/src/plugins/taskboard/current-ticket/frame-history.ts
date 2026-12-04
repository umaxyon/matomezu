// ワークルームの枠の履歴: チケットをまたいで、そのワークルームが関わったチケット履歴の行（書いた AI か、行が名指すワークルーム）と、
// そのワークルームが問うたクエスチョンの吹き出しを、新しい順に FRAME_LIMIT 件まで。無くなったチケットの物は出さない（番号を添えられない）
import { type HistoryRecord, newestFirst, rowWorkrooms } from "../ticket-history"
import { type SheetBubble, type TimelineEntry, timelineOf } from "../ticket-screen/sheets"

export const FRAME_LIMIT = 30

export function workroomTimeline(
  workroom: string,
  lines: readonly HistoryRecord[],
  bubbles: readonly SheetBubble[],
  hasTicket: (ticket: string) => boolean,
): TimelineEntry[] {
  const rows = newestFirst(lines.filter(l => hasTicket(l.ticket) && rowWorkrooms(l).includes(workroom)))
  const asked = bubbles.filter(b => b.ticket !== undefined && hasTicket(b.ticket))
  return timelineOf(rows, asked).slice(0, FRAME_LIMIT)
}
