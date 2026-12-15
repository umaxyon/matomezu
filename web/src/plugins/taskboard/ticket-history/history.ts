// チケット履歴: チケット 1 枚についての、書いた者・時点・題（起票・取りかかり・完了・本文の更新など）・文の 1 行。1 行が 1 件のレコードで、足すだけ（直す・消すアクションは無い）。
// 人が見るための物で、AI には見せない（aiBrief を持たない）。行の多くはチケットのアクションが操作の中で書く（rows.ts）。題は taskboard の題の表（rows.ts の TOPICS）の id
import { REMOVED } from "../../../plugin-api"
import { migrateByIn } from "../by"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { TICKET } from "../ticket"
import { completedTicketsText } from "./completed"
import { HISTORY_RECORD, TOPIC } from "./rows"

export const HISTORY = kit.defineSubject({
  id: "ticket-history",
  shownToVisitors: true,
  title: "ticket history",
  aiDescription:
    "One line of a ticket's history: the ticket's id, the topic (such as filed, started, moved or completed, with the workrooms and lanes it names), the text, the time and who wrote it (the user, or the workroom of an AI as it was then). Lines are only added.",
  record: HISTORY_RECORD,
  // 版 2: 書いた者の鳥と配色を、頭の無い名前から base の列挙の値の id にした
  version: 2,
  migrate: { 1: migrateByIn("by") },
  refers: h => [{ subject: TICKET.id, id: h.ticket }],
  // チケットが消えたら、同じ書き込みでその行も消す（消えた先の片付け）
  boundRecords: [
    { subject: TICKET.id, reads: gone => ({ where: [{ key: "ticket", eq: gone }] }), without: () => REMOVED },
  ],
  // 索引キー: どのチケットの行か・題・時点（画面が useRecords の where で絞る）
  keys: {
    ticket: { type: "text", of: h => h.ticket },
    topic: { type: "text", of: h => h.topic },
    at: { type: "text", of: h => h.at },
  },
  searchTexts: h => ({ body: h.text }),
  // 参加した AI に、そのワークルームが片付けたチケットを添える（完了の行から引く。完了は担当を外すので、担当からは引けない）
  aiJoinedWorkroomReads: [kit.name("ticket-history"), TICKET.id, PROJECT.id],
  aiJoinedWorkroom: (workroom, read) =>
    completedTicketsText(
      workroom,
      read,
      read.find(kit.name("ticket-history"), [{ key: "topic", eq: TOPIC.complete }]).flatMap(r => {
        const row = HISTORY_RECORD.safeParse(r)
        return row.success ? [row.data] : []
      }),
    ),
})

// チケット履歴の行を新しい順に（同じ時点なら id の降順）。画面ごとに並べ方を変えず、ここで 1 つに決める
export const newestFirst = <T extends { at: string; id: string }>(rows: readonly T[]): T[] =>
  [...rows].sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id))
