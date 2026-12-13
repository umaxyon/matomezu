// 消したチケットのリリースノートの行: 完了のチケットを消すときに、記入済みのリリースノートの行を残したもの（ticket-remove の releaseNoteLine keep が、同じ書き込みで作る）。
// 元のチケットの番号・完了の時点・ストーリー・文を持ち、リリースノートのページにチケットの行と同じく並ぶ（notes.ts）。開き方は持たないので、行を押しても開かない。
// プロジェクトが消えたら消え、ストーリーが消えたらストーリーを外す（消えた先の片付け）。プロジェクトを消すと一緒に消えるので、プロジェクトアーカイブに入る
import { z } from "zod"
import { REMOVED } from "../../../plugin-api"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { STORY } from "../story"

const KEPT_RELEASE_NOTE_RECORD = z.strictObject({
  id: z.string().min(1),
  project: z.string().min(1),
  number: z.number().int().min(1), // 元のチケットの番号（行の番号の見せ方は、読むときにプロジェクトのチケットプレフィクスから作る）
  at: z.string(), // 元のチケットを完了した時点
  story: z.string().min(1).optional(), // 元のチケットのストーリー（無ければ持たない）
  text: z.string().min(1),
})

export const KEPT_RELEASE_NOTE = kit.defineSubject({
  id: "kept-release-note",
  title: "kept release note line",
  aiDescription:
    "A line of the release notes of a project that was kept when its completed ticket was removed (by the user). It has the project's id, the removed ticket's number, the time the ticket was completed (at), its story's id when it had one, and the text of the line. It is shown in the release notes like the lines of tickets. It cannot be changed; it is removed with its project.",
  record: KEPT_RELEASE_NOTE_RECORD,
  // 伝言などは、リリースノートのページの行（行の id はこのレコードの id）に付く
  annotations: { anchors: k => [k.id] },
  refers: k => [
    { subject: PROJECT.id, id: k.project },
    ...(k.story === undefined ? [] : [{ subject: STORY.id, id: k.story }]),
  ],
  boundRecords: [
    { subject: PROJECT.id, reads: gone => ({ where: [{ key: "project", eq: gone }] }), without: () => REMOVED },
    {
      subject: STORY.id,
      reads: gone => ({ where: [{ key: "story", eq: gone }] }),
      without: (k, gone) => {
        if (k.story !== gone) return k
        const { story: _, ...rest } = k
        return rest
      },
    },
  ],
  keys: {
    project: { type: "text", of: k => k.project },
    story: { type: "text", of: k => k.story },
    at: { type: "text", of: k => k.at }, // 元のチケットを完了した時点（一覧の並び）
  },
  // 一覧は完了した順に 100 件ずつ（チケットを消して残すたびに増える。続きは before で取る）
  aiList: { order: { key: "at", dir: "asc" }, limit: 100 },
  aiBrief: k => `#${k.number} ${k.text}`,
})
