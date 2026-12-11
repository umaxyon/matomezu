// 参加した AI に添える、そのワークルームが片付けたチケット（base の aiJoinedWorkroom）: 完了の行（topic-complete）が担当から外したワークルームに
// そのワークルームが入っている物を、新しい順に COMPLETED_SHOWN 件まで、番号・名前・リリースノートの 1 行で
import { NO_RECORD, type RecordReader } from "../../../plugin-api"
import { recordIn } from "../../base"
import { PROJECT } from "../project"
import { TICKET } from "../ticket"
import { ticketLabel } from "../ticket/label"

// 添える件数
const COMPLETED_SHOWN = 5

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
    const ticket = recordIn(read, TICKET, row.ticket)
    if (ticket === NO_RECORD) continue
    const project = recordIn(read, PROJECT, ticket.project)
    const note = ticket.releaseNote?.state === "written" ? `: ${ticket.releaseNote.text}` : ""
    lines.push(
      `- ${ticketLabel(project === NO_RECORD ? "" : project.prefix, ticket.number)} "${ticket.name}" (${row.at.slice(0, 10)})${note}`,
    )
  }
  return lines.length > 0
    ? `Tickets your workroom completed lately (newest first, with their release notes):\n${lines.join("\n")}`
    : undefined
}
