// クエスチョンのページのフィールド: 質問文 question と、選択肢 choices（無ければ自由入力だけ。pick は択一 one か複数 many）。選択肢は id で指し、推しの印は recommended。
// 選択肢・スニペット・コールアウトは id なしで受けて id を振る（利用者は鳥ツールで、その id に伝言やマークを付ける）。直すときは、前と同じ物（選択肢はラベル、
// スニペットは文、コールアウトは種類と文が同じ物）は前の id を継ぐ（相談された間に AI が直しても、選んでいた選択肢と、変えなかった物に付けたアノテーションが残る）。
// 目に見える物の話は図（scrap）で見せさせ、図で見せられない長い説明は、ワーカーブックのほかのページに書かせ、そのページを説明のページ detail で指す（問いの文の下に、そのページを開くリンクを出す）。
// 字数の上限（問いの文・問いの名前・選択肢の説明）は、AI が書くときに受ける形だけに付け、ページのデータの形には付けない（上限より長い問いの文を持つページも読める）。字数は字（コードポイント）で数える
import { z } from "zod"
import { idRef } from "../../../plugin-api"
import {
  type Callouts,
  CalloutsSchema,
  calloutsInput,
  MAX_CALLOUTS,
  MAX_SNIPPETS,
  type PageFieldsWay,
  pageFieldsWay,
  type Snippets,
  SnippetsSchema,
  SPOTS_FIT,
  snippetsInput,
  TOUR_SPOTS_AI_DESCRIPTION,
  type TourSpot,
  TourSpotsSchema,
  textUpTo,
  tourSpotsRefused,
  tourViewsAIDescription,
} from "../../base"

export const MAX_QUESTION_LENGTH = 300
export const MAX_QUESTION_TITLE_LENGTH = 60
export const MAX_CHOICE_DESCRIPTION_LENGTH = 150

// 問いの文が長いとき: 目に見える物の話は図（scrap）で見せ、ほかの長い説明は説明のページへ
const SHOW_OR_MOVE_TO_DETAIL =
  "keep it short. When it is about something seen (a screen, a layout, a flow), draw it in a page of the same worker book and show it with scrap; put any other long explanation in a page of the same worker book (@matomezu/base:worker-page-add, with the same owner) and point to it with detail"
// 選択肢の説明が長いとき
const MOVE_TO_QUESTION = "keep a choice's description short and explain in the question (its figure or detail)"

const LABEL = z.string().trim().min(1)

// 問いの名前（問いの見出し）を受ける形（question-ask と、ページのタイプの pageTitleInput）
export const QUESTION_TITLE_INPUT = textUpTo(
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
  description: textUpTo(z.string().trim().min(1), MAX_CHOICE_DESCRIPTION_LENGTH, `too long: ${MOVE_TO_QUESTION}`)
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
export const QUESTION_TEXT_INPUT = textUpTo(
  QUESTION_TEXT,
  MAX_QUESTION_LENGTH,
  `too long: ${SHOW_OR_MOVE_TO_DETAIL}`,
).describe(
  `The question, in Markdown, at most ${MAX_QUESTION_LENGTH} characters: ${SHOW_OR_MOVE_TO_DETAIL}. When you ask about several items, put them in a bulleted list, not in one paragraph`,
)

// 説明のページ: 同じワーカーブックのページの id
export const DETAIL = idRef(z.string().min(1))
export const DETAIL_INPUT = DETAIL.describe(
  "The id of a page of the same worker book with a longer explanation of what a figure cannot show (such as reasons or history), such as a markdown page: write it first (in the same call too, filling detail). A link to it is shown under the question",
)

// スニペットを受ける形: 写す物だけを入れさせ、貼る所の説明は問いの文か見出しに書かせる
export const NEW_SNIPPETS = snippetsInput({
  tooLong:
    "too long for a snippet: a snippet is only what the user copies; show what is only to be read in callouts, and where to paste it goes in the question or the label",
  description: `Texts for the user to copy and paste as they are (such as a command, or a message to paste to another AI), each in a box with a Copy button that copies the whole text, ${MAX_SNIPPETS} at most. Put in each text only what is pasted, so that it is used without cutting anything out: where to paste it and what to do before or after go in the question or the label, not in the text. What the user only reads goes in callouts`,
})

// コールアウトを受ける形
export const NEW_CALLOUTS = calloutsInput({
  tooLong: SHOW_OR_MOVE_TO_DETAIL,
  description: `What the user only reads but should notice (such as a list of the ideas you weigh, or a caution), each in a box with its title, shown under the question's figure, ${MAX_CALLOUTS} at most and each kind once. Its text is counted apart from the question's. What the user copies goes in snippets`,
})

// ツアー: 問いの下のボタンから利用者が見る、ツアースポットの並び（AI が問いの見どころを順に指す）
export const TOUR = TourSpotsSchema
export const TOUR_DESCRIPTION = `A tour the user can take from a button under the question, pointing at what the question is about one spot at a time (such as the places in a book a change touches). ${TOUR_SPOTS_AI_DESCRIPTION}`
// ツアーを受ける形（物をページを言わずに指せば断る。機能台帳に無いランドマークは、列挙の印で perform が断る）
const TOUR_INPUT = TOUR.superRefine((spots, ctx) => {
  const refused = tourSpotsRefused(spots)
  if (refused !== SPOTS_FIT) ctx.addIssue({ code: "custom", message: refused })
})

const OPTION = z.strictObject({ ...OPTION_SHAPE, id: z.string().min(1) })

export const CHOICES = z
  .strictObject({ pick: z.enum(["one", "many"]), options: z.array(OPTION).min(2) })
  .refine(c => distinctLabels(c.options) && new Set(c.options.map(o => o.id)).size === c.options.length)
export type QuestionChoices = z.output<typeof CHOICES>

// 受けた物 next に id を振った物。前の物 before のうち keyOf が同じ物の id を継ぎ（前のどれか 1 つにだけ）、ほかは makeId で振る
function withIds<T extends object>(
  before: readonly (T & { id?: string })[],
  next: readonly T[],
  keyOf: (t: T) => string,
  makeId: () => string,
): (T & { id: string })[] {
  const left = new Map<string, string>()
  for (const b of [...before].reverse()) if (b.id !== undefined) left.set(keyOf(b), b.id)
  return next.map(n => {
    const kept = left.get(keyOf(n))
    left.delete(keyOf(n))
    return { ...n, id: kept ?? makeId() }
  })
}

// ページ page の今の並び（無いか形に合わなければ空）
const listOf = <T>(schema: z.ZodType<readonly T[]>, value: unknown): readonly T[] => schema.safeParse(value).data ?? []

// 作るときも直すときも、質問文と選択肢とスニペットとコールアウトと説明のページとツアーを受ける（直すときに choices を null にすると、選択肢を外して自由入力だけにする。snippets・callouts・detail・tour を null にすると外す）
const write = (
  page: Readonly<Record<string, unknown>>,
  input: {
    question?: string
    choices?: z.output<typeof NEW_CHOICES> | null
    snippets?: Snippets | null
    callouts?: Callouts | null
    detail?: string | null
    tour?: readonly TourSpot[] | null
  },
  makeId: () => string,
) => ({
  fields: {
    ...(input.tour === undefined ? {} : { tour: input.tour ?? undefined }),
    ...(input.question === undefined ? {} : { question: input.question }),
    ...(input.snippets === undefined
      ? {}
      : {
          snippets:
            input.snippets === null
              ? undefined
              : withIds(listOf(SnippetsSchema, page.snippets), input.snippets, s => s.text, makeId),
        }),
    ...(input.callouts === undefined
      ? {}
      : {
          callouts:
            input.callouts === null
              ? undefined
              : withIds(listOf(CalloutsSchema, page.callouts), input.callouts, c => `${c.kind}\n${c.text}`, makeId),
        }),
    ...(input.detail === undefined ? {} : { detail: input.detail ?? undefined }),
    ...(input.choices === undefined
      ? {}
      : {
          choices:
            input.choices === null
              ? undefined
              : {
                  pick: input.choices.pick,
                  options: withIds(
                    listOf(z.array(OPTION), (page.choices as { options?: unknown } | undefined)?.options),
                    input.choices.options,
                    o => o.label,
                    makeId,
                  ),
                },
        }),
  },
})

export const pageFieldsInput: { add: PageFieldsWay; update: PageFieldsWay } = {
  add: pageFieldsWay({
    args: catalog =>
      z.strictObject({
        question: QUESTION_TEXT_INPUT,
        choices: NEW_CHOICES.optional(),
        snippets: NEW_SNIPPETS.optional(),
        callouts: NEW_CALLOUTS.optional(),
        detail: DETAIL_INPUT.optional(),
        tour: TOUR_INPUT.describe(`${TOUR_DESCRIPTION} ${tourViewsAIDescription(catalog)}`).optional(),
      }),
    write: (page, input, makeId) => write(page, input, makeId),
  }),
  update: pageFieldsWay({
    args: catalog =>
      z.strictObject({
        tour: TOUR_INPUT.nullable()
          .describe(`${TOUR_DESCRIPTION} ${tourViewsAIDescription(catalog)} Replaces the tour; null removes it`)
          .optional(),
        question: QUESTION_TEXT_INPUT.optional(),
        choices: NEW_CHOICES.nullable()
          .describe(
            "The choices, replacing them (a choice keeps its id when its label stays the same); null removes them",
          )
          .optional(),
        snippets: NEW_SNIPPETS.nullable().describe("The snippets, replacing them; null removes them").optional(),
        callouts: NEW_CALLOUTS.nullable().describe("The callouts, replacing them; null removes them").optional(),
        detail: DETAIL.nullable()
          .describe("The id of a page of the same worker book with a longer explanation, replacing it; null removes it")
          .optional(),
      }),
    write: (page, input, makeId) => write(page, input, makeId),
  }),
}
