// クエスチョンのページのタイプ: クエスチョンのページ 1 枚が 1 つの質問で、いつもクエスチョン（このタイプのバインダ）に入る。AI だけが書く（答えの形を書いたタイプは base の AI 書きのタイプで、作る・中身を変えるは認可ステップ ai-written が、名前を変える・1 枚だけ消すは question-by-ai が守る）。
// 名前が問いの見出し、フィールドが質問文（マークダウン）と選択肢とスニペットと説明のページ（fields.ts）。図は、同じワーカーブックのバインダの外のページを、スクラップボックス 1 つで映す（位置はビューが決まった並びで決めるので、x・y は使わない）。
// 答えの形（base の answer。アンサーシートに貯まる）は、選んだ選択肢の id と書いた文。AI には選択肢の文を添えて送る
import { z } from "zod"
import type { ItemId } from "../../../plugin-api"
import { type ItemPage, idInText } from "../../../plugin-api"
import {
  ASSET_ID,
  type Callouts,
  CalloutsSchema,
  DOCUMENT_THEME_TYPE,
  MARKDOWN_DOCUMENT_TOKENS,
  NO_ANSWER,
  NO_PROBLEM,
  PAPER_IDS,
  parseMarkdown,
  type Scrap,
  ScrapSchema,
  type Snippets,
  SnippetsSchema,
  type TourSpot,
  visibleTextIn,
} from "../../base"
import {
  CHOICES,
  DETAIL,
  pageFieldsInput,
  QUESTION_TEXT,
  QUESTION_TITLE_INPUT,
  type QuestionChoices,
  TOUR,
} from "./fields"
import { kit } from "./kit"
import { questionMarkdown, questionOffsets } from "./question-text"

export const SCRAP_BOX = "@matomezu/scrap:shape-scrap-box" satisfies ItemId

// クエスチョンのビューの右クリックのメニュー（何も受け取らない。書く所では文字の右クリックのまま）
export const QUESTION_CONTEXT = kit.name("question-context")

// クエスチョンのプレゼンテーション: ステージに紙を置かず、ビューが問いを描く
export const QUESTION_PRESENTATION = kit.definePresentation({ id: "question", paper: false, drawn: false })

// 1 つの答えに添えられる画像の数（1 つの問いへの答えに、何か所かを示すスクリーンショットを添えるのに足りる数）
export const ANSWER_IMAGES_MAX = 3

const ANSWER = z.strictObject({
  chosen: z.array(z.string().min(1)).min(1).optional(), // 選んだ選択肢の id
  text: z.string().optional(), // 書いた文
  // 添えた画像（アセットの id。AI には base が images として添える）
  images: z
    .array(ASSET_ID)
    .min(1)
    .max(ANSWER_IMAGES_MAX)
    .refine(ids => new Set(ids).size === ids.length, { message: "the same image twice" })
    .optional(),
})
export type Answer = z.output<typeof ANSWER>

// ページ page の質問文（無ければ空）
export const questionOf = (page: ItemPage): string => {
  const parsed = QUESTION_TEXT.safeParse((page as { question?: unknown }).question)
  return parsed.success ? parsed.data : ""
}

// 答え answer の形に合う物（合わなければ空の答え）
export const answerIn = (answer: unknown): Answer => {
  const parsed = ANSWER.safeParse(answer)
  return parsed.success ? parsed.data : {}
}

// スクラップボックスの項目のうち、スクラップの物（スクラップボックスは枠線の項目も持つので、ほかの項目は捨てて確かめる）
const BOXED_SCRAP = z.object(ScrapSchema.shape)

// ページ page の図のスクラップ（スクラップボックスが無いか、形に合わなければ undefined）
export const scrapOf = (page: ItemPage): Scrap | undefined => {
  const box = (page.items ?? []).find(i => i.item === SCRAP_BOX)
  const parsed = BOXED_SCRAP.safeParse(box?.props)
  return parsed.success ? parsed.data : undefined
}

// 問いの図の範囲の下に足す余白（縮める前の図の px）。AI の渡す範囲は、下の端が字にかかりやすい
export const FIGURE_BOTTOM_MARGIN = 16

// 問いの図に描くスクラップ: AI の渡したスクラップ scrap の範囲の下を FIGURE_BOTTOM_MARGIN だけ広げた物（元のページの外に出た所は、図の地のまま）
export const figureScrapOf = (scrap: Scrap): Scrap => ({
  ...scrap,
  area: { ...scrap.area, h: scrap.area.h + FIGURE_BOTTOM_MARGIN / scrap.scale },
})

// ページ page の図を置いたスクラップボックスの id（無ければ undefined。鳥ツールで図に付けるアンカー）
export const scrapBoxIdOf = (page: ItemPage): string | undefined =>
  (page.items ?? []).find(i => i.item === SCRAP_BOX)?.id

// ページ page の説明のページの id（無ければ undefined）
export const detailOf = (page: ItemPage): string | undefined => {
  const parsed = DETAIL.safeParse((page as { detail?: unknown }).detail)
  return parsed.success ? parsed.data : undefined
}

// 問いの文（マークダウンの文書）のテーマキー: base の物を名指し（QUESTION_BORROWED）、字の大きさと行の高さだけは、問いの画面の既定で自分が宣言する。
const OWN_DOCUMENT = { "markdown-font-size": "15px", "markdown-line-height": "1.8" } as const
const QUESTION_BORROWED = MARKDOWN_DOCUMENT_TOKENS.map(t => t.id).filter(
  id => !Object.keys(OWN_DOCUMENT).some(name => id.endsWith(`:${name}`)),
)
// 質問文 text の原文の [start, end) の、描いた文書に見える字
export function questionSpanLabel(text: string, span: { start: number; end: number }): string {
  const { toText } = questionOffsets(text)
  return visibleTextIn(parseMarkdown(questionMarkdown(text)), toText(span.start), toText(span.end))
}

// ページ page の id の物の名前: 選択肢はラベル、スニペットは見出し（無ければ文）、コールアウトは題（どれでもなければ空）
function partLabel(page: ItemPage, id: string): string {
  const choice = choicesOf(page)?.options.find(o => o.id === id)
  if (choice) return choice.label
  const snippet = snippetsOf(page).find(s => s.id === id)
  if (snippet) return snippet.label ?? snippet.text
  return calloutsOf(page).find(c => c.id === id)?.title ?? ""
}

// ページ page の選択肢（無ければ undefined）
export const choicesOf = (page: ItemPage): QuestionChoices | undefined => {
  const parsed = CHOICES.safeParse((page as { choices?: unknown }).choices)
  return parsed.success ? parsed.data : undefined
}

// ページ page のスニペット（無いか形に合わなければ空）
export const snippetsOf = (page: ItemPage): Snippets => {
  const parsed = SnippetsSchema.safeParse((page as { snippets?: unknown }).snippets)
  return parsed.success ? parsed.data : []
}

// ページ page のツアーのスポット（無いか形に合わなければ空）
export const tourOf = (page: ItemPage): readonly TourSpot[] => {
  const parsed = TOUR.safeParse((page as { tour?: unknown }).tour)
  return parsed.success ? parsed.data : []
}

// ページ page のコールアウト（無いか形に合わなければ空）
export const calloutsOf = (page: ItemPage): Callouts => {
  const parsed = CalloutsSchema.safeParse((page as { callouts?: unknown }).callouts)
  return parsed.success ? parsed.data : []
}

// 答え answer が、ページ page の今の選択肢に合わない理由（合えば NO_PROBLEM。答えが無くても送れる）
function answerProblem(page: ItemPage, answer: unknown): string | typeof NO_PROBLEM {
  if (answer === NO_ANSWER) return NO_PROBLEM
  const { chosen } = answer as Answer
  if (!chosen) return NO_PROBLEM
  const choices = choicesOf(page)
  if (!choices) return `page ${idInText(page.id)} has no choices to pick`
  if (choices.pick === "one" && chosen.length > 1) return `page ${idInText(page.id)} takes one choice`
  if (new Set(chosen).size !== chosen.length) return `a choice of page ${idInText(page.id)} is picked twice`
  const gone = chosen.find(id => !choices.options.some(o => o.id === id))
  return gone === undefined ? NO_PROBLEM : `choice ${gone} is not on page ${idInText(page.id)} any more`
}

// AI に送る答え: 選んだ選択肢に、その文を添える（添えた画像は base が images として添えるので、ここには載せない）
function aiAnswer(page: ItemPage, answer: unknown): unknown {
  const { chosen, text } = answer as Answer
  const options = choicesOf(page)?.options ?? []
  return {
    ...(chosen ? { chosen: chosen.map(id => ({ id, label: options.find(o => o.id === id)?.label })) } : {}),
    ...(text === undefined ? {} : { text }),
  }
}

// スクラップボックスは 1 つまで
const holds = (page: object): boolean => {
  const items = (page as { items?: readonly unknown[] }).items
  return (items?.length ?? 0) <= 1
}

export const QUESTION = kit.definePageType({
  id: "question",
  version: 1,
  title: "Question",
  grouping: "binder", // バインダがクエスチョン（問うたびにアンサーシートが 1 件できる）
  pageFieldsInput,
  pageTitleInput: QUESTION_TITLE_INPUT, // AI が付ける問いの名前は短い見出しに（question-ask・page-update・entry-rename）
  paper: { allowed: PAPER_IDS, default: "@matomezu/base:a4", orientation: "portrait" },
  fields: {
    question: QUESTION_TEXT.describe("The question"),
    choices: CHOICES.describe("The choices, each with its id (none: the user only writes an answer)").optional(),
    snippets: SnippetsSchema.describe("Texts for the user to copy, each in a box with a Copy button").optional(),
    callouts: CalloutsSchema.describe("Texts the user only reads, each in a box with its title and kind").optional(),
    detail: DETAIL.describe("The id of a page of the worker book with a longer explanation").optional(),
    tour: TOUR.describe("The tour the user can take from a button under the question").optional(),
  },
  items: { allowed: [SCRAP_BOX] },
  // 利用者は鳥ツールで、問いの文の字・選択肢・図に伝言やマークを付けて、問うた AI に相談できる（base のアンサーシートの consults）
  annotations: { texts: ["question"] },
  tools: "@matomezu/base:select-bird",
  labelOf: (page, id) => partLabel(page, id), // 選択肢・スニペット・コールアウトの名前（base の labelOf）
  spanLabelOf: (page, span) => questionSpanLabel(questionOf(page), span), // 質問文のスパンの名前は描いた字（base の spanLabelOf）
  holds,
  actions: { without: ["@matomezu/base:page-add"] }, // クエスチョンのページを作るのは question-ask（ページを足す一覧にも出さない）
  theme: "@matomezu/base:standard",
  themeTypes: [DOCUMENT_THEME_TYPE],
  presentation: QUESTION_PRESENTATION.id,
  tokens: Object.entries(OWN_DOCUMENT).map(([id, value]) => ({ id, value, shades: "one" })),
  borrowedTokens: QUESTION_BORROWED,
  answer: {
    schema: ANSWER,
    problem: (_catalog, page, answer) => answerProblem(page, answer),
    aiAnswer,
    assetsOf: answer => ANSWER.parse(answer).images ?? [],
  },
})
