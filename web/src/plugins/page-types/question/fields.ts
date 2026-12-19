// クエスチョンのページのフィールド: 質問文 question と、選択肢 choices（無ければ自由入力だけ。pick は択一 one か複数 many）。選択肢は id で指し、推しの印は recommended。
// 選択肢・スニペット・コールアウトは id なしで受けて id を振る（利用者は鳥ツールで、その id に伝言やマークを付ける）。直すときは、前と同じ物（選択肢はラベル、
// スニペットは文、コールアウトは種類と文が同じ物）は前の id を継ぐ（相談された間に AI が直しても、選んでいた選択肢と、変えなかった物に付けたアノテーションが残る）。
// 目に見える物の話は図（scrap）で見せさせ、図で見せられない長い説明は、ワーカーブックのほかのページに書かせ、そのページを説明のページ detail で指す（問いの文の下に、そのページを開くリンクを出す）。
// 字数の上限（問いの文・問いの名前・選択肢の説明）は、AI が書くときに受ける形だけに付け、ページのデータの形には付けない（上限より長い問いの文を持つページも読める）。字数は字（コードポイント）で数える
import { z } from "zod"
import { idRef } from "../../../plugin-api"
import {
  type PageFieldsWay,
  pageFieldsWay,
  SPOTS_FIT,
  TOUR_SPOTS_AI_DESCRIPTION,
  type TourSpot,
  TourSpotsSchema,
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
).describe(
  `The question, in Markdown, at most ${MAX_QUESTION_LENGTH} characters: ${SHOW_OR_MOVE_TO_DETAIL}. When you ask about several items, put them in a bulleted list, not in one paragraph`,
)

// 説明のページ: 同じワーカーブックのページの id
export const DETAIL = idRef(z.string().min(1))
export const DETAIL_INPUT = DETAIL.describe(
  "The id of a page of the same worker book with a longer explanation of what a figure cannot show (such as reasons or history), such as a markdown page: write it first (in the same call too, filling detail). A link to it is shown under the question",
)

export const MAX_SNIPPETS = 5
export const MAX_SNIPPET_LENGTH = 500

// スニペット: 利用者に写させる文。文字どおりに見せて写すので、trim せず、\n も改行にしない
const SNIPPET_TEXT = z.string().refine(t => t.trim() !== "", "a snippet must not be blank")
const SNIPPET_SHAPE = {
  text: SNIPPET_TEXT,
  label: z
    .string()
    .trim()
    .min(1)
    .describe("A short heading shown above it, to tell snippets apart (such as where it is pasted)")
    .optional(),
}
// id の無いスニペットもある（それには、鳥ツールで付けられない）
const SNIPPET = z.strictObject({ ...SNIPPET_SHAPE, id: z.string().min(1).optional() })

const NEW_SNIPPET = z.strictObject({
  ...SNIPPET_SHAPE,
  text: upTo(
    SNIPPET_TEXT,
    MAX_SNIPPET_LENGTH,
    "too long for a snippet: a snippet is only what the user copies; show what is only to be read in callouts, and where to paste it goes in the question or the label",
  ).describe(
    `Only the text the user pastes, exactly as written (kept as it is: a \\n stays a backslash and n), at most ${MAX_SNIPPET_LENGTH} characters`,
  ),
})

export const SNIPPETS = z.array(SNIPPET).min(1).max(MAX_SNIPPETS)
export type QuestionSnippets = z.output<typeof SNIPPETS>

export const NEW_SNIPPETS = z
  .array(NEW_SNIPPET)
  .min(1)
  .max(MAX_SNIPPETS)
  .describe(
    `Texts for the user to copy and paste as they are (such as a command, or a message to paste to another AI), each in a box with a Copy button that copies the whole text, ${MAX_SNIPPETS} at most. Put in each text only what is pasted, so that it is used without cutting anything out: where to paste it and what to do before or after go in the question or the label, not in the text. What the user only reads goes in callouts`,
  )

// コールアウト: 利用者に見せて目立たせる、題と種類の付いた文（写させない）。種類は色なし plain・情報 info・注意 warn で、1 つの問いに 2 つまで、同じ種類は 1 つだけ
const CALLOUT_KINDS = ["plain", "info", "warn"] as const
export type CalloutKind = (typeof CALLOUT_KINDS)[number]
const MAX_CALLOUTS = 2
export const MAX_CALLOUT_TITLE_LENGTH = MAX_QUESTION_TITLE_LENGTH
// 文の字数の上限: 色なしは長めに、種類付きは短く
export const MAX_CALLOUT_TEXT_LENGTH: Readonly<Record<CalloutKind, number>> = { plain: 300, info: 200, warn: 200 }

const CALLOUT_TEXT = z.string().trim().min(1)
// id の無いコールアウトもある（それには、鳥ツールで付けられない）
const CALLOUT = z.strictObject({
  id: z.string().min(1).optional(),
  kind: z.enum(CALLOUT_KINDS),
  title: z.string().trim().min(1),
  text: CALLOUT_TEXT,
})

// 種類が重ならない
const distinctKinds = (callouts: readonly { kind: CalloutKind }[]): boolean =>
  new Set(callouts.map(c => c.kind)).size === callouts.length
const KINDS_TWICE = "two callouts have the same kind"

export const CALLOUTS = z.array(CALLOUT).min(1).max(MAX_CALLOUTS).refine(distinctKinds, KINDS_TWICE)
export type QuestionCallouts = z.output<typeof CALLOUTS>

const NEW_CALLOUT = z
  .strictObject({
    kind: z
      .enum(CALLOUT_KINDS)
      .describe(
        `plain: no color (text up to ${MAX_CALLOUT_TEXT_LENGTH.plain} characters); info: something to know (up to ${MAX_CALLOUT_TEXT_LENGTH.info}); warn: something to take care of (up to ${MAX_CALLOUT_TEXT_LENGTH.warn})`,
      ),
    title: upTo(
      z.string().trim().min(1),
      MAX_CALLOUT_TITLE_LENGTH,
      "the callout's title is too long: keep it a short heading",
    ).describe("A short heading shown at its top"),
    text: CALLOUT_TEXT.describe("What it shows, in Markdown"),
  })
  .superRefine((c, ctx) => {
    const max = MAX_CALLOUT_TEXT_LENGTH[c.kind]
    if ([...c.text].length > max)
      ctx.addIssue({
        code: "custom",
        path: ["text"],
        message: `too long for a ${c.kind} callout (at most ${max} characters): ${SHOW_OR_MOVE_TO_DETAIL}`,
      })
  })

export const NEW_CALLOUTS = z
  .array(NEW_CALLOUT)
  .min(1)
  .max(MAX_CALLOUTS)
  .refine(distinctKinds, KINDS_TWICE)
  .describe(
    `What the user only reads but should notice (such as a list of the ideas you weigh, or a caution), each in a box with its title, shown under the question's figure, ${MAX_CALLOUTS} at most and each kind once. Its text is counted apart from the question's. What the user copies goes in snippets`,
  )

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
    snippets?: QuestionSnippets | null
    callouts?: QuestionCallouts | null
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
              : withIds(listOf(SNIPPETS, page.snippets), input.snippets, s => s.text, makeId),
        }),
    ...(input.callouts === undefined
      ? {}
      : {
          callouts:
            input.callouts === null
              ? undefined
              : withIds(listOf(CALLOUTS, page.callouts), input.callouts, c => `${c.kind}\n${c.text}`, makeId),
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
    args: () =>
      z.strictObject({
        question: QUESTION_TEXT_INPUT,
        choices: NEW_CHOICES.optional(),
        snippets: NEW_SNIPPETS.optional(),
        callouts: NEW_CALLOUTS.optional(),
        detail: DETAIL_INPUT.optional(),
        tour: TOUR_INPUT.describe(TOUR_DESCRIPTION).optional(),
      }),
    write: (page, input, makeId) => write(page, input, makeId),
  }),
  update: pageFieldsWay({
    args: () =>
      z.strictObject({
        tour: TOUR_INPUT.nullable().describe(`${TOUR_DESCRIPTION} Replaces the tour; null removes it`).optional(),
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
