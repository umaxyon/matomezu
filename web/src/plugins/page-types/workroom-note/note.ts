// ワークルームのノートのページのタイプ: ワークルーム自身のワーカーブックにいつも置く 2 枚（ワークルームノートと運用ノート）と、
// 管理者のブックに置く管理者ノートと、プロジェクト情報のブックに置くプロジェクトの管理者ノート。どれかはページのフィールド which で決まり、変えられない。
// ページは中身を持たず、行はレコード（line.ts）で、ページに結ぶ。ページを足す一覧には出さず、作るのは base（ワークルーム自身のブックを書くとき欠けていれば足す。workroomPages）。
// ページを消すことは base の認可ステップ page-stays が止める（stays）。1 冊のブックに同じ区分のページは 1 枚だけ（認可ステップ note-writers）
import { z } from "zod"
import type { BackyardId } from "../../../plugin-api"
import { DOCUMENT_THEME_TYPE, PAPER_IDS, pageFieldsWay } from "../../base"
import { NOTE_AI_DRAWN } from "./ai-drawn"
import { NOTE_AI_JOINED } from "./ai-joined"
import { kit } from "./kit"

// ノートの区分: ワークルームノート（今の状況・やりかけ・待っている事）と運用ノート（長く効く進め方・環境の決まり）は、ワークルームのノート。
// 管理者ノート（全プロジェクトに共通の、管理者の役の決まり）とプロジェクトの管理者ノート（そのプロジェクトだけの、管理者の役の決まり）は、管理者が替わっても渡るノート
export const WORKROOM_KINDS = ["workroom", "operations"] as const
const ADMIN_KINDS = ["admin", "project-admin"] as const
const NOTE_KINDS = [...WORKROOM_KINDS, ...ADMIN_KINDS] as const
export type NoteKind = (typeof NOTE_KINDS)[number]
export type AdminKind = (typeof ADMIN_KINDS)[number]
export const NOTE_KIND = z.enum(NOTE_KINDS)

// 区分 kind が、管理者が替わっても渡るノートか
export const isAdminKind = (kind: NoteKind): kind is AdminKind => (ADMIN_KINDS as readonly string[]).includes(kind)

// 管理者ノートを置くバックヤード（base の管理者のブック）と、プロジェクトの管理者ノートを置くバックヤード（taskboard のプロジェクト情報）。id で名指す
const ADMIN_BOOK_BACKYARD = "@matomezu/base:admin-book" satisfies BackyardId
const PROJECT_INFO_BACKYARD = "@matomezu/taskboard:project-info" satisfies BackyardId

export const NOTE_PRESENTATION = kit.definePresentation({ id: "workroom-note", paper: false, drawn: false })

export const WORKROOM_NOTE = kit.definePageType({
  id: "workroom-note",
  version: 1,
  title: "Workroom note page",
  grouping: "none",
  grow: { always: { up: false, down: true, left: false, right: false } },
  paper: { allowed: PAPER_IDS, default: "@matomezu/base:a4", orientation: "portrait" },
  fields: {
    which: NOTE_KIND.describe(
      "Which notebook the page is: the workroom note or the operations note of a workroom, the administrator's note or a project's administrator's note",
    ),
  },
  // 作るときは base の受け方（kind を確かめる）。直すときは何も受けない（区分を変えさせない）
  pageFieldsInput: { update: pageFieldsWay({ args: z.strictObject({}), write: () => ({ fields: {} }) }) },
  items: { allowed: [] },
  actions: { without: ["@matomezu/base:page-add"] },
  theme: "@matomezu/base:standard",
  themeTypes: [DOCUMENT_THEME_TYPE],
  presentation: NOTE_PRESENTATION.id,
  tools: "@matomezu/base:select-bird",
  tokens: [],
  stays: true,
  workroomPages: [
    { title: kit.message("Workroom note"), fields: { which: "workroom" } },
    { title: kit.message("Operations note"), fields: { which: "operations" } },
  ],
  workroomPageLines: kit.message("Workroom note lines"),
  backyardPages: [
    { backyard: ADMIN_BOOK_BACKYARD, title: kit.message("Administrator's note"), fields: { which: "admin" } },
    { backyard: PROJECT_INFO_BACKYARD, title: kit.message("Administrator's note"), fields: { which: "project-admin" } },
  ],
  aiDrawn: NOTE_AI_DRAWN, // AI の read_page に、ビューと同じ行を drawn で見せる
  aiJoinedPage: NOTE_AI_JOINED, // 参加した AI に、行を中身ごと渡す
})

// ページ page（ページの JSON）のノートの区分（このタイプのページでなければ undefined）
export function noteKindOf(page: { type?: unknown; which?: unknown }): NoteKind | undefined {
  if (page.type !== WORKROOM_NOTE.id) return undefined
  const kind = NOTE_KIND.safeParse(page.which)
  return kind.success ? kind.data : undefined
}
