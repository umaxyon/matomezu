// プロジェクト用語集のページのタイプ: プロジェクトごとに、用語の行（用語・意味・分類）と使わない言葉（語・代わりの案内）を持つ。
// プロジェクト情報のブック（taskboard のバックヤード project-info。id で名指す）に 1 枚在り、バックヤードの持ち主がブックを作る・変える書き込みで足す（backyardPages）。
// ページは隠しページで生まれ（Off）、glossary-switch で見せる（On）・隠す（Off）。ページを足す一覧には出さず、消す・動かすは base の認可ステップ page-stays が止める（stays）。
// 行と使わない言葉を書くのは利用者だけ（actions.ts の userOnly のアクション）で、base のフィールドのアクションは何も受けない
import { z } from "zod"
import type { ItemPage } from "../../../plugin-api"
import { DOCUMENT_THEME_TYPE, PAPER_IDS, pageFieldsWay, type withBackyardBook } from "../../base"
import { kit } from "./kit"

// 書庫（ページとフォルダの表）
type Library = Parameters<typeof withBackyardBook>[0]

// 用語集を置くバックヤード（taskboard のプロジェクト情報）と、その workKey のレコードの種類（プロジェクト）。id で名指す
export const PROJECT_INFO_BACKYARD = "@matomezu/taskboard:project-info"
export const PROJECT_SUBJECT = "@matomezu/taskboard:project"

// 分類の無い行の分類
export const NO_CATEGORY = ""

const TermSchema = z.strictObject({
  id: z.string().min(1),
  term: z.string().min(1),
  meaning: z.string(),
  category: z.string().describe(`The category, free text; ${JSON.stringify(NO_CATEGORY)} for none`),
})
const BannedSchema = z.strictObject({
  id: z.string().min(1),
  word: z.string().min(1),
  instead: z.string().describe("What to say instead, or why not to use it"),
})
export type Term = z.output<typeof TermSchema>
export type Banned = z.output<typeof BannedSchema>

export const GLOSSARY_PRESENTATION = kit.definePresentation({ id: "project-glossary", paper: false })

// base のページのフィールドの受け方: 作るときも直すときも何も受けない（行は用語集のアクションだけが書く）
const NOTHING = pageFieldsWay({ args: z.strictObject({}), write: () => ({ fields: {} }) })

export const PROJECT_GLOSSARY = kit.definePageType({
  id: "project-glossary",
  version: 1,
  title: "Project glossary",
  grouping: "none",
  grow: { always: { up: false, down: true, left: false, right: false } },
  paper: { allowed: PAPER_IDS, default: "@matomezu/base:a4", orientation: "portrait" },
  fields: {
    terms: z.array(TermSchema).describe("The project's terms; none when missing").optional(),
    banned: z.array(BannedSchema).describe("Words the project does not use; none when missing").optional(),
  },
  pageFieldsInput: { add: NOTHING, update: NOTHING },
  items: { allowed: [] },
  actions: { without: ["@matomezu/base:page-add"] },
  theme: "@matomezu/base:standard",
  themeTypes: [DOCUMENT_THEME_TYPE],
  presentation: GLOSSARY_PRESENTATION.id,
  tools: "@matomezu/base:select-bird",
  // 用語の表の見た目: 罫・見出しの行の地・偶数の行の地。既定はページのテーマの土台の色なので、テーマ（明暗も）に付いて変わる
  tokens: [
    { id: "glossary-line", fallback: "line" },
    { id: "glossary-head-fill", fallback: "surface" },
    { id: "glossary-stripe", fallback: "surface" },
  ],
  // AI の read_page の目次では、用語の行の代わりに分類ごとの id と用語だけを見せ、item で 1 行を引く
  aiFieldsOutline: {
    aiDescription:
      'With outline, terms is [{category, terms: [{id, term}]}] (category "" for the terms without one) instead of the whole rows; with item (an id from there), read_page answers that one row with its meaning. Read these rather than the whole page.',
    fields: {
      terms: {
        outlineOf: page =>
          termGroupsOf(termsOf(page)).map(g => ({
            category: g.category,
            terms: g.terms.map(({ id, term }) => ({ id, term })),
          })),
        itemOf: (page, id) => termsOf(page).find(t => t.id === id),
      },
    },
  },
  stays: true,
  hideable: "born-hidden",
  backyardPages: [{ backyard: PROJECT_INFO_BACKYARD, title: kit.message("Project glossary"), fields: {} }],
})

// ページ page（ページの JSON）が用語集のページか
export const isGlossaryPage = (page: { type?: unknown }): boolean => page.type === PROJECT_GLOSSARY.id

// 用語集のページ page の用語の行（無ければ空）
export const termsOf = (page: Readonly<Record<string, unknown>>): readonly Term[] => {
  const terms = z.array(TermSchema).safeParse(page.terms)
  return terms.success ? terms.data : []
}

// 用語集のページ page の使わない言葉（無ければ空）
export const bannedOf = (page: Readonly<Record<string, unknown>>): readonly Banned[] => {
  const banned = z.array(BannedSchema).safeParse(page.banned)
  return banned.success ? banned.data : []
}

// 分類ごとにまとめた用語の行: 分類は初めて出た順、分類の無い行は末尾。分類の中は足した順（直しても動かない）
export function termGroupsOf(terms: readonly Term[]): readonly { category: string; terms: readonly Term[] }[] {
  const order = [...new Set(terms.map(t => t.category))].sort(
    (a, b) => Number(a === NO_CATEGORY) - Number(b === NO_CATEGORY),
  )
  return order.map(category => ({ category, terms: terms.filter(t => t.category === category) }))
}

// 用語の行で使う分類（初めて出た順。分類の無い物は除く）
export const categoriesOf = (terms: readonly Term[]): readonly string[] =>
  [...new Set(terms.map(t => t.category))].filter(c => c !== NO_CATEGORY)

// 用語集のページ page の用語の行を terms に替えたページ
export const withTerms = (page: ItemPage, terms: readonly Term[]): ItemPage => ({ ...page, terms }) as ItemPage

// 用語集のページ page の使わない言葉を banned に替えたページ
export const withBanned = (page: ItemPage, banned: readonly Banned[]): ItemPage => ({ ...page, banned }) as ItemPage

// 書庫 library の、プロジェクト project のプロジェクト情報のブックの id と、その中の用語集のページ（隠しページ抜きの書庫では、Off なら undefined）
export function glossaryIn(library: Library, project: string): { book: string; page: ItemPage } | undefined {
  const key = { subject: PROJECT_SUBJECT, id: project }
  for (const yard of Object.values(library.folders)) {
    if (yard.folderRole !== "backyard" || yard.backyard !== PROJECT_INFO_BACKYARD) continue
    const book = yard.lineup.find(b => b.workKey.subject === key.subject && b.workKey.id === key.id)?.id
    const row = book === undefined ? undefined : library.folders[book]
    if (book === undefined || row?.folderRole !== "book") return undefined
    const page = row.lineup.flatMap(e => library.pages[e.id] ?? []).find(isGlossaryPage)
    return page ? { book, page: page as ItemPage } : undefined
  }
  return undefined
}
