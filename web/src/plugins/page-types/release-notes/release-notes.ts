// リリースノートのページのタイプ: ページはフィールドもアイテムも持たず、行はページのブックの在るバックヤードの持ち主が答える（lines.ts）。
// プレゼンテーションはステージに紙を置かず、ビューが日付ごとの行を縦に並べる。いつも可変ページで、下へ増やす。
// ページを作るのは、バックヤードの持ち主のアクション（タスクボードの release-note-write）で、ページを足す一覧には出さない。ページを消すことは認可ステップ release-notes-stay が止める
import { DOCUMENT_THEME_TYPE, PAPER_IDS } from "../../base"
import { RELEASE_NOTES_AI_DRAWN } from "./ai-drawn"
import { kit } from "./kit"

export const RELEASE_NOTES_PRESENTATION = kit.definePresentation({ id: "release-notes", paper: false })

export const RELEASE_NOTES = kit.definePageType({
  id: "release-notes",
  version: 1,
  title: "Release notes",
  grouping: "none",
  grow: { always: { up: false, down: true, left: false, right: false } },
  paper: { allowed: PAPER_IDS, default: "@matomezu/base:a4", orientation: "portrait" },
  items: { allowed: [] },
  actions: { without: ["@matomezu/base:page-add"] },
  theme: "@matomezu/base:standard",
  themeTypes: [DOCUMENT_THEME_TYPE],
  presentation: RELEASE_NOTES_PRESENTATION.id,
  tools: "@matomezu/base:select-bird", // 鳥の道具で行（アンカーはレコードの id）を指して AI に伝える
  tokens: [],
  aiDrawn: RELEASE_NOTES_AI_DRAWN, // AI の read_page に、ビューと同じ日ごとの行を drawn で見せる
})
