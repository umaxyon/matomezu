// 参加した AI に添える、そのワークルームが片付けたチケット（base の aiJoinedWorkroom）: 完了の行（topic-complete）が担当から外したワークルームに
// そのワークルームが入っている物を、新しい順に COMPLETED_SHOWN 件まで、番号・名前・リリースノートの 1 行で
import type { RecordReader } from "../../../plugin-api"
import { PROJECT, type Project } from "../project"
import { TICKET } from "../ticket"
import { ticketLabel } from "../ticket/label"

// 添える件数
const COMPLETED_SHOWN = 5

// 形 schema に合えばその値、合わなければ undefined
const parsed = <T>(
  schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } },
  value: unknown,
) => {
  const r = schema.safeParse(value)
  return r.success ? r.data : undefined
}

// 読み口 read（チケット履歴・チケット・プロジェクトを読める）から、ワークルーム workroom が片付けたチケットの文（無ければ undefined）。
// rows は完了の行（読み口から引いた物）
export function completedTicketsText(
  workroom: string,
  read: RecordReader,
  rows: readonly { id: string; ticket: string; at: string; released?: readonly string[] }[],
): string | undefined {
  const seen = new Set<string>()
  const lines: string[] = []
  const sorted = [...rows].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
  for (const row of sorted) {
    if (lines.length >= COMPLETED_SHOWN) break
    if (!row.released?.includes(workroom) || seen.has(row.ticket)) continue
    seen.add(row.ticket)
    const ticket = parsed(TICKET.record, read.record(TICKET.id, row.ticket))
    if (!ticket) continue
    const project: Project | undefined = parsed(PROJECT.record, read.record(PROJECT.id, ticket.project))
    const note = ticket.releaseNote?.state === "written" ? `: ${ticket.releaseNote.text}` : ""
    lines.push(
      `- ${ticketLabel(project?.prefix ?? "", ticket.number)} "${ticket.name}" (${row.at.slice(0, 10)})${note}`,
    )
  }
  return lines.length > 0
    ? `Tickets your workroom completed lately (newest first, with their release notes):\n${lines.join("\n")}`
    : undefined
}
