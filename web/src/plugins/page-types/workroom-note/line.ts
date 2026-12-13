// ノートの行: ワークルームのノートのページ（note.ts）の 1 行ずつを持つレコード。行はページに結び（boundEntry）、ページが完全に消えると core が同じ書き込みで消す。
// 行を書いた（直した）時点 at を持ち、画面と AI は「N 日前」を添える。日数では消さない。ノートの字数は、行の字数の合計（charsOf）
import { z } from "zod"
import type { RecordReader } from "../../../plugin-api"
import { kit } from "./kit"

// 管理者ノートとプロジェクトの管理者ノートの行の役 role（書けるのは、そのときの管理者のワークルームの AI と利用者）
export const ADMIN_ROLE = "admin"

// 書ける AI は、workroom（ノートのページが在るワーカーブックのワークルーム）か role（管理者の印で決まる役）の、どちらか 1 つで決まる
const NoteLineSchema = z
  .strictObject({
    id: z.string().min(1),
    workroom: z.string().min(1).optional(),
    role: z.literal(ADMIN_ROLE).optional(),
    page: z.string().min(1), // 結ぶノートのページ
    text: z.string().min(1),
    at: z.string(), // 書いた（直した）時点（ctx.now）
  })
  .refine(l => (l.workroom === undefined) !== (l.role === undefined), "a line has either workroom or role")
type LineFields = Omit<z.output<typeof NoteLineSchema>, "workroom" | "role">
export type NoteLine = LineFields &
  ({ workroom: string; role?: undefined } | { role: typeof ADMIN_ROLE; workroom?: undefined })

export const NOTE_LINE = kit.defineSubject({
  id: "note-line",
  title: "Workroom note line",
  aiDescription: `A line of a workroom note, an operations note, the administrator's note or a project's administrator's note. Read the lines on the page itself (read_page shows them as drawn) and change them with ${kit.name("note-line-add")}, ${kit.name("note-line-update")} and ${kit.name("note-line-remove")}.`,
  record: NoteLineSchema,
  keys: {
    page: { type: "text", of: l => l.page },
    workroom: { type: "text", of: l => l.workroom },
  },
  // ビジターの窓にも渡す（ノートのページを読むだけで見せる）
  shownToVisitors: true,
  // ノートのページが完全に消えたら、その行も core が同じ書き込みで消す
  boundEntry: "page",
})

// 文 text の字数（ノートの上限に数える数。画面と AI とアクションが同じ数え方をする）
export const charsOf = (text: string): number => [...text].length

// 行 lines の字数の合計
export const noteCharsOf = (lines: readonly Pick<NoteLine, "text">[]): number =>
  lines.reduce((n, l) => n + charsOf(l.text), 0)

// 行 lines の 1 行を changed に置き換えた（無ければ足した）ときの、前と後の字数と、上限 limit で断るか（後が上限を超えて、前より増えるときだけ断る。
// 消すこと・超えたノートから移すこと・縮める直しは通す）。アクションと画面が同じ決まりで数える
export function overLimitOf(
  lines: readonly Pick<NoteLine, "id" | "text">[],
  changed: Pick<NoteLine, "id" | "text">,
  limit: number,
) {
  const before = noteCharsOf(lines)
  const after = noteCharsOf([...lines.filter(l => l.id !== changed.id), changed])
  return { before, after, refused: after > limit && after > before }
}

// レコード record を行として読んだ物（行でなければ undefined）
export function noteLineOf(record: unknown): NoteLine | undefined {
  const line = NOTE_LINE.record.safeParse(record)
  return line.success ? (line.data as NoteLine) : undefined
}

// 読み口 read から、ページ page の行（書いた時点の新しい順）
export function linesOfPage(read: Pick<RecordReader, "find">, page: string): NoteLine[] {
  return read
    .find(NOTE_LINE.id, [{ key: "page", eq: page }])
    .flatMap(r => {
      const line = noteLineOf(r)
      return line ? [line] : []
    })
    .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))
}

// 時点 at から時点 now まで、暦で何日たったか（このコンピュータの暦の日付で数える。読めない時点なら 0）
export function daysAgo(at: string, now: Date): number {
  const then = new Date(at)
  if (Number.isNaN(then.getTime())) return 0
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  return Math.max(0, Math.round((day(now) - day(then)) / 86_400_000))
}
