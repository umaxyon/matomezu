// リリースノートの行: プロジェクト情報のブック（workKey がプロジェクト）のリリースノートのページに並べる行を、そのプロジェクトのチケットから答える
// （バックヤードの拡張ポイント notes。リリースノートのプラグインが書き足した物）。載るのは、リリースノートの文を書いた（releaseNote written）チケットと、消したチケットから残した行（kept.ts）。
// 時点はチケットの閉じた時点（completedAt）、まとまりはチケットのストーリー（同じプロジェクトの物だけ。順はストーリーの番号）
import { NO_RECORD, parsedRecord, type RecordReader, type WorkKey } from "../../../plugin-api"
import { recordIn } from "../../base"
import { PROJECT } from "../project"
import { STORY } from "../story"
import { releaseNoteLineIdOf, TICKET } from "../ticket"
import { ticketLabel } from "../ticket/label"
import { KEPT_RELEASE_NOTE } from "./kept"

export const NOTES_READS: readonly string[] = [PROJECT.id, TICKET.id, STORY.id, KEPT_RELEASE_NOTE.id]

// 行に使うフィールドだけの、チケットのレコードの形（何百枚も読むので、ほかのフィールドは確かめない）
const LINE_TICKET = {
  record: TICKET.record
    .pick({ id: true, number: true, story: true, updatedAt: true, completedAt: true, releaseNote: true })
    .strip(),
}

// 読み口 read で、ブックの workKey key のプロジェクトの、リリースノートの行
export function releaseNoteLinesOf(key: WorkKey, read: RecordReader) {
  if (key.subject !== PROJECT.id) return []
  const project = recordIn(read, PROJECT, key.id)
  if (project === NO_RECORD) return []
  const tickets = read
    .find(TICKET.id, [
      { key: "project", eq: project.id },
      { key: "releaseNote", eq: "written" },
    ])
    .map(t => parsedRecord(LINE_TICKET, t))
  const readGroup = (story: string) => {
    const found = recordIn(read, STORY, story)
    return found === NO_RECORD || found.project !== project.id
      ? ("none" as const)
      : { id: found.id, name: found.name, order: found.number }
  }
  // ストーリーの id → まとまり（同じストーリーの行が多いので、1 度だけ引く）
  const groups = new Map<string, ReturnType<typeof readGroup>>()
  const groupOf = (story: string | undefined) => {
    if (story === undefined) return "none" as const
    const group = groups.get(story) ?? readGroup(story)
    groups.set(story, group)
    return group
  }
  // 消したチケットから残した行（行の id はそのレコードの id。開き方が無いので、押しても開かない）
  const kept = read.find(KEPT_RELEASE_NOTE.id, [{ key: "project", eq: project.id }]).flatMap(r => {
    const k = parsedRecord(KEPT_RELEASE_NOTE, r)
    if (k === NO_RECORD) return []
    return [
      {
        id: k.id,
        record: { subject: KEPT_RELEASE_NOTE.id, id: k.id },
        at: k.at,
        label: ticketLabel(project.prefix, k.number),
        group: groupOf(k.story),
        text: k.text,
      },
    ]
  })
  const ofTickets = tickets.flatMap(t => {
    if (t === NO_RECORD || t.releaseNote?.state !== "written") return []
    return [
      {
        id: releaseNoteLineIdOf(t.id),
        record: { subject: TICKET.id, id: t.id },
        // 書いたチケットは完了しているので閉じた時点を持つ（最終更新は、型の上で要るだけ）
        at: t.completedAt ?? t.updatedAt,
        label: ticketLabel(project.prefix, t.number),
        group: groupOf(t.story),
        text: t.releaseNote.text,
      },
    ]
  })
  return [...ofTickets, ...kept]
}
