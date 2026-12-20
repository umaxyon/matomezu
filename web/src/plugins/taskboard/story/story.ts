// ストーリー: プロジェクトの中で、チケットをまとめる単位。1 件が 1 件のレコードで、プロジェクトの id（project）を持つ。
// 番号（number）はプロジェクトごとの連番で、使い回さない（番号の表の区切りがプロジェクトの id）。S01〜S99 の 2 桁までで、100 本目は足せない。
// チケットはストーリーを id で 0 か 1 つ指す（消すと、消えた先の片付けで、同じ書き込みでチケットから外れる。チケットの boundRecords）。
// 完了は持たず、チケットから数える。閉じる（closed）は利用者か AI が決め、閉じたストーリーには新しくチケットを入れられない（今入っている物はそのまま）。
// 作業のレコードではない（担当・カレントワーク・ワーカーブックを持たない）。
// ストーリーの地図の上の位置（pos。格子の目）と、ストーリーの矢印の先（links。同じプロジェクトのストーリーの id）を持つ。矢印は見せるだけで、何も止めない。
// 消したストーリーを指す矢印は、story-remove が同じ書き込みでほかのストーリーの links から外す。
// 矢印はカードの上を通らない（story-map の arrowShape）: カードに塞がれる矢印は story-link が断り、story-add・story-update（位置）が同じ書き込みで外す

import { z } from "zod"
import { NO_RECORD, parsedRecord, REMOVED } from "../../../plugin-api"
import { BY, migrateByIn } from "../by"
import { kit } from "../kit"
import { PROJECT } from "../project"
import { storyLabel } from "./label"
import { cellKey, STORY_MAP_COLUMNS, STORY_MAP_ROWS } from "./story-map"

export const STORY_NAME_MAX = 30
export const STORY_NUMBER_MAX = 99 // 番号は 2 桁まで（ストーリープレフィクスと合わせて 3 字の固定）
// 期限: 日付だけ（YYYY-MM-DD）
const DUE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
export const DUE = z.string().regex(DUE_PATTERN)

// ストーリーの地図の格子の目（列 x・行 y）
export const POS = z.strictObject({
  x: z
    .number()
    .int()
    .min(0)
    .max(STORY_MAP_COLUMNS - 1),
  y: z
    .number()
    .int()
    .min(0)
    .max(STORY_MAP_ROWS - 1),
})

const STORY_RECORD = z.strictObject({
  id: z.string().min(1),
  project: z.string().min(1),
  number: z.number().int().min(1).max(STORY_NUMBER_MAX),
  name: z.string().trim().min(1).max(STORY_NAME_MAX),
  body: z.string(), // ねらい・受け入れ条件など（markdown）
  prompt: z.string(), // AI への指示（どんなチケットが属するかなど。書けるのは利用者だけ）
  closed: z.boolean(),
  due: DUE.optional(), // 期限（無ければ持たない）
  pos: POS, // ストーリーの地図の上の位置（格子の目。同じプロジェクトのストーリーと重ならない）
  links: z.array(z.string().min(1)), // ストーリーの矢印の先（同じプロジェクトのほかのストーリーの id。重ねない）
  createdAt: z.string(),
  createdBy: BY,
  updatedAt: z.string(),
})

export { storyLabel }

// ストーリー s の番号の見せ方（record でプロジェクトが読めなければプレフィクス無し。チケットの aiBrief も使う）
export function storyLabelIn(
  s: { project: string; number: number },
  record: (subject: string, id: string) => unknown,
): string {
  const project = parsedRecord(PROJECT, record(PROJECT.id, s.project))
  return storyLabel(project === NO_RECORD ? "" : project.storyPrefix, s.number)
}

// ストーリー story の、ストーリーの地図の右の詳細の id（詳細のアンカー。カードと同時に描くので、ストーリーそれ自身の id と分ける）
export const storySideIdOf = (story: string) => `${story}:side`

export const STORY = kit.defineSubject({
  id: "story",
  shownToVisitors: true,
  title: "story",
  aiDescription:
    "A story: a group of tickets in a project, between the project and its tickets. It has the project's id, a number (counted for each project and never reused, 1 to 99; shown with the project's story prefix as two digits, such as S01), a name, a body (markdown: its aim and when it is done), a prompt (the user's instructions to AIs about its tickets, such as which tickets belong to it: follow it; only the user writes it), closed (no ticket can be put into a closed story; the tickets in it stay), due (the date it is due, YYYY-MM-DD, when it has one), pos (its card's cell on the story map of the project: a grid of 12 columns x 0-11 and 9 rows y 0-8, one card in a cell), links (the ids of the stories of the same project its arrows point to on the story map; arrows only show an order or a relation and stop nothing) and who made it and when. A ticket belongs to no story or to one story of its project (the story of the ticket). A story has no lanes of its own: its tickets are on the lanes of the project. A story is not completed by itself: count its tickets in the done lane (read_records for tickets with where project and story). The list shows each story's prompt when it has one. A closed story is left out of the list by default (the index key closed has a value only on closed stories, so give no closed in where to list the open ones): the list says how many it left out.",
  record: STORY_RECORD,
  // 版 2: 作った者の鳥と配色を、頭の無い名前から base の列挙の値の id にした
  version: 2,
  migrate: { 1: migrateByIn("createdBy") },
  // 伝言などは、ストーリーそれ自身（地図のカード）と、ストーリーの地図の右の詳細に付く
  annotations: { anchors: s => [s.id, storySideIdOf(s.id)] },
  refers: s => [{ subject: PROJECT.id, id: s.project }],
  // プロジェクトが消えたら、同じ書き込みでそのストーリーも消す（消えた先の片付け）
  boundRecords: [
    { subject: PROJECT.id, reads: gone => ({ where: [{ key: "project", eq: gone }] }), without: () => REMOVED },
  ],
  // プロジェクトのストーリーを探す（チケットがストーリーを名前・番号で指すときの候補）。closed は閉じていれば 1（開いていれば値なし）
  keys: {
    project: { type: "text", of: s => s.project },
    number: { type: "number", of: s => s.number },
    name: { type: "text", of: s => s.name },
    closed: { type: "number", of: s => (s.closed ? 1 : undefined) },
    cell: { type: "text", of: s => cellKey(s.pos) }, // ストーリーの地図の目（例 3,1。同じプロジェクトで重なる目を断るのに使う）
    createdAt: { type: "text", of: s => s.createdAt }, // 作った時点（一覧の並び）
  },
  numbered: true,
  // 一覧は作った順に 100 件ずつ（閉じた物も溜まり、プロジェクトが増えるだけ増える。続きは before で取る）
  aiList: { order: { key: "createdAt", dir: "asc" }, limit: 100 },
  // 一覧の 1 行に、プロンプトを添える（起票する AI が、全文を開かずにストーリーを選べるように。空なら添えない）
  aiRow: s => (s.prompt.trim() === "" ? {} : { prompt: s.prompt }),
  aiBrief: (s, ctx) => `${storyLabelIn(s, ctx.record)} ${s.name}${s.closed ? " (closed)" : ""}`,
  aiListed: { unlistedKey: "closed", unlisted: "closed stories (list them with unlisted include or only)" },
})

// ストーリーのレコードの形
export type Story = z.output<typeof STORY.record>
