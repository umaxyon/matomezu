// リリースノートの行: プロジェクト情報のブック（workKey がプロジェクト）のリリースノートのページに並べる行を、そのプロジェクトのチケットから答える
// （バックヤードの拡張ポイント notes。リリースノートのプラグインが書き足した物）。載るのは、リリースノートの文を書いた（releaseNote written）チケット。
// 時点はチケットの閉じた時点（completedAt）、まとまりはチケットのストーリー（同じプロジェクトの物だけ。順はストーリーの番号）
import type { RecordReader, WorkKey } from "../../../plugin-api"
import { PROJECT, type Project } from "../project"
import { STORY, type Story } from "../story"
import { TICKET, type Ticket } from "../ticket"
import { ticketLabel } from "../ticket/label"

// チケット ticket のリリースノートの行の id（行のアンカー。チケットそれ自身の id と分ける）
const releaseNoteLineIdOf = (ticket: string) => `${ticket}:release-note`

export const NOTES_READS: readonly string[] = [PROJECT.id, TICKET.id, STORY.id]

// 読み口 read で、ブックの workKey key のプロジェクトの、リリースノートの行
export function releaseNoteLinesOf(key: WorkKey, read: RecordReader) {
  if (key.subject !== PROJECT.id) return []
  const project = read.record(PROJECT.id, key.id) as Project | "none"
  if (project === "none") return []
  const tickets = read.find(TICKET.id, [
    { key: "project", eq: project.id },
    { key: "releaseNote", eq: "written" },
  ]) as Ticket[]
  return tickets.flatMap(t => {
    if (t.releaseNote?.state !== "written") return []
    const story = t.story === undefined ? "none" : (read.record(STORY.id, t.story) as Story | "none")
    return [
      {
        id: releaseNoteLineIdOf(t.id),
        record: { subject: TICKET.id, id: t.id },
        // 書いたチケットは完了しているので閉じた時点を持つ（最終更新は、型の上で要るだけ）
        at: t.completedAt ?? t.updatedAt,
        label: ticketLabel(project.prefix, t.number),
        group:
          story === "none" || story.project !== project.id
            ? ("none" as const)
            : { id: story.id, name: story.name, order: story.number },
        text: t.releaseNote.text,
      },
    ]
  })
}
