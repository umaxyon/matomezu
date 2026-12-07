// クエスチョンのページのフィールド: 質問文 question と、選択肢 choices（無ければ自由入力だけ。pick は択一 one か複数 many）。選択肢は id で指し、推しの印は recommended。
// 作るときも直すときも、選択肢は id なしで受けて振り直す（答えているクエスチョンは AI が変えられないので、id を保たなくてよい）。
// 目に見える物の話は図（scrap）で見せさせ、図で見せられない長い説明は、ワーカーブックのほかのページに書かせ、そのページを説明のページ detail で指す（問いの文の下に、そのページを開くリンクを出す）。
// 字数の上限（問いの文・問いの名前・選択肢の説明）は、AI が書くときに受ける形だけに付け、ページのデータの形には付けない（上限より長い問いの文を持つページも読める）。字数は字（コードポイント）で数える
import { z } from "zod"
import { type CoreCatalog, idRef } from "../../../plugin-api"
import {
  type PageFieldsWay,
  pageFieldsWay,
  SPOTS_FIT,
  TOUR_SPOTS_AI_DESCRIPTION,
  type TourSpot,
  TourSpotsSchema,
  tourSpotsArgs,
  tourSpotsRefused,
} from "../../base"

export const MAX_QUESTION_LENGTH = 300
export const MAX_QUESTION_TITLE_LENGTH = 60
export const MAX_CHOICE_DESCRIPTION_LENGTH = 150

// 字数 max までを受ける形（超えたら、AI への断りの文 message）
const upTo = (schema: z.ZodString, max: number, message: string) =>
  schema.refine(t => [...t].length <= max, `${message} (at most ${max} characters)`)
// 問いの文が長いとき: 目に見える物の話は図（scrap）で見せ、ほかの長い説明は説明のページへ
const SHOW_OR_MOVE_TO_DETAIL =
  "keep it short. When it is about something seen (a screen, a layout, a flow), draw it in a page of the same worker book and show it with scrap; put any other long explanation in a page of the same worker book (@matomezu/base:worker-page-add, with the same owner) and point to it with detail"
// 選択肢の説明が長いとき
const MOVE_TO_QUESTION = "keep a choice's description short and explain in the question (its figure or detail)"

const LABEL = z.string().trim().min(1)

// 問いの名前（問いの見出し）を受ける形（question-ask と、ページのタイプの pageTitleInput）
export const QUESTION_TITLE_INPUT = upTo(
  z.string().trim().min(1),
  MAX_QUESTION_TITLE_LENGTH,
  "the title is too long: keep it a short heading and write the rest in the question",
)

// 選択肢の形（ページのデータ）。AI が書くときは、説明の字数を絞った NEW_OPTION で受ける
const OPTION_SHAPE = {
  label: LABEL.describe("The choice as the user reads it"),
  description: z.string().trim().min(1).describe("What choosing it means").optional(),
  recommended: z
    .literal(true)
    .describe("Mark the choice you recommend (do not write (Recommended) in the label)")
    .optional(),
}

const NEW_OPTION = z.strictObject({
  ...OPTION_SHAPE,
  description: upTo(z.string().trim().min(1), MAX_CHOICE_DESCRIPTION_LENGTH, `too long: ${MOVE_TO_QUESTION}`)
    .describe("What choosing it means")
    .optional(),
})

// 選択肢の文が重ならない
const distinctLabels = (options: readonly { label: string }[]): boolean =>
  new Set(options.map(o => o.label)).size === options.length

export const NEW_CHOICES = z
  .strictObject({
    pick: z.enum(["one", "many"]).describe("one: the user picks one choice; many: any number of them"),
    options: z.array(NEW_OPTION).min(2),
  })
  .refine(c => distinctLabels(c.options), "two choices have the same label")
  .describe("The choices (without them, the user only writes an answer). A box to write in is always there too")

export const QUESTION_TEXT = z.string().trim().min(1)

// 問いの文を受ける形
export const QUESTION_TEXT_INPUT = upTo(
  QUESTION_TEXT,
  MAX_QUESTION_LENGTH,
  `too long: ${SHOW_OR_MOVE_TO_DETAIL}`,
).describe(`The question, in Markdown, at most ${MAX_QUESTION_LENGTH} characters: ${SHOW_OR_MOVE_TO_DETAIL}`)

// 説明のページ: 同じワーカーブックのページの id
export const DETAIL = idRef(z.string().min(1))
export const DETAIL_INPUT = DETAIL.describe(
  "The id of a page of the same worker book with a longer explanation of what a figure cannot show (such as reasons or history), such as a markdown page: write it first (in the same call too, filling detail). A link to it is shown under the question",
)

export const MAX_SNIPPETS = 5

// スニペット: 利用者に写させる文。文字どおりに見せて写すので、trim せず、\n も改行にしない
const SNIPPET = z.strictObject({
  text: z
    .string()
    .refine(t => t.trim() !== "", "a snippet must not be blank")
    .describe("The text the user copies, exactly as written (kept as it is: a \\n stays a backslash and n)"),
  label: z.string().trim().min(1).describe("A short heading shown above it (to tell snippets apart)").optional(),
})

export const SNIPPETS = z
  .array(SNIPPET)
  .min(1)
  .max(MAX_SNIPPETS)
  .describe(`Texts for the user to copy (such as a command), each in a box with a Copy button, ${MAX_SNIPPETS} at most`)
export type QuestionSnippets = z.output<typeof SNIPPETS>

// ツアー: 問いの下のボタンから利用者が見る、ツアースポットの並び（AI が問いの見どころを順に指す）
export const TOUR = TourSpotsSchema
export const TOUR_DESCRIPTION = `A tour the user can take from a button under the question, pointing at what the question is about one spot at a time (such as the places in a book a change touches). ${TOUR_SPOTS_AI_DESCRIPTION}`
// ツアーを受ける形（機能台帳に無いランドマークを指せば断る）
const tourInput = (catalog: CoreCatalog) =>
  tourSpotsArgs(catalog).superRefine((spots, ctx) => {
    const refused = tourSpotsRefused(catalog, spots)
    if (refused !== SPOTS_FIT) ctx.addIssue({ code: "custom", message: refused })
  })

const OPTION = z.strictObject({ ...OPTION_SHAPE, id: z.string().min(1) })

export const CHOICES = z
  .strictObject({ pick: z.enum(["one", "many"]), options: z.array(OPTION).min(2) })
  .refine(c => distinctLabels(c.options) && new Set(c.options.map(o => o.id)).size === c.options.length)
export type QuestionChoices = z.output<typeof CHOICES>

// 受けた選択肢 choices に id を振った物
const choicesWithIds = (choices: z.output<typeof NEW_CHOICES>, makeId: () => string): QuestionChoices => ({
  pick: choices.pick,
  options: choices.options.map(o => ({ id: makeId(), ...o })),
})

// 作るときも直すときも、質問文と選択肢とスニペットと説明のページとツアーを受ける（直すときに choices を null にすると、選択肢を外して自由入力だけにする。snippets・detail・tour を null にすると外す）
const write = (
  input: {
    question?: string
    choices?: z.output<typeof NEW_CHOICES> | null
    snippets?: QuestionSnippets | null
    detail?: string | null
    tour?: readonly TourSpot[] | null
  },
  makeId: () => string,
) => ({
  fields: {
    ...(input.tour === undefined ? {} : { tour: input.tour ?? undefined }),
    ...(input.question === undefined ? {} : { question: input.question }),
    ...(input.snippets === undefined ? {} : { snippets: input.snippets ?? undefined }),
    ...(input.detail === undefined ? {} : { detail: input.detail ?? undefined }),
    ...(input.choices === undefined
      ? {}
      : { choices: input.choices === null ? undefined : choicesWithIds(input.choices, makeId) }),
  },
})

export const pageFieldsInput: { add: PageFieldsWay; update: PageFieldsWay } = {
  add: pageFieldsWay({
    args: (catalog: CoreCatalog) =>
      z.strictObject({
        question: QUESTION_TEXT_INPUT,
        choices: NEW_CHOICES.optional(),
        snippets: SNIPPETS.optional(),
        detail: DETAIL_INPUT.optional(),
        tour: tourInput(catalog).describe(TOUR_DESCRIPTION).optional(),
      }),
    write: (_page, input, makeId) => write(input, makeId),
  }),
  update: pageFieldsWay({
    args: (catalog: CoreCatalog) =>
      z.strictObject({
        tour: tourInput(catalog)
          .nullable()
          .describe(`${TOUR_DESCRIPTION} Replaces the tour; null removes it`)
          .optional(),
        question: QUESTION_TEXT_INPUT.optional(),
        choices: NEW_CHOICES.nullable()
          .describe("The choices, replacing them (new ids are given); null removes them")
          .optional(),
        snippets: SNIPPETS.nullable().describe("The snippets, replacing them; null removes them").optional(),
        detail: DETAIL.nullable()
          .describe("The id of a page of the same worker book with a longer explanation, replacing it; null removes it")
          .optional(),
      }),
    write: (_page, input, makeId) => write(input, makeId),
  }),
}
