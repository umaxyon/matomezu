// クエスチョンのページのフィールド: 質問文 question と、選択肢 choices（無ければ自由入力だけ。pick は択一 one か複数 many）。選択肢は id で指し、推しの印は recommended。
// 作るときも直すときも、選択肢は id なしで受けて振り直す（答えているクエスチョンは AI が変えられないので、id を保たなくてよい）
import { z } from "zod"
import { type PageFieldsWay, pageFieldsWay } from "../../base"

const LABEL = z.string().trim().min(1)

const NEW_OPTION = z.strictObject({
  label: LABEL.describe("The choice as the user reads it"),
  description: z.string().trim().min(1).describe("What choosing it means").optional(),
  recommended: z
    .literal(true)
    .describe("Mark the choice you recommend (do not write (Recommended) in the label)")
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

const OPTION = NEW_OPTION.extend({ id: z.string().min(1) })

export const CHOICES = z
  .strictObject({ pick: z.enum(["one", "many"]), options: z.array(OPTION).min(2) })
  .refine(c => distinctLabels(c.options) && new Set(c.options.map(o => o.id)).size === c.options.length)
export type QuestionChoices = z.output<typeof CHOICES>

// 受けた選択肢 choices に id を振った物
const choicesWithIds = (choices: z.output<typeof NEW_CHOICES>, makeId: () => string): QuestionChoices => ({
  pick: choices.pick,
  options: choices.options.map(o => ({ id: makeId(), ...o })),
})

// 作るときも直すときも、質問文と選択肢とスニペットを受ける（直すときに choices を null にすると、選択肢を外して自由入力だけにする。snippets を null にすると外す）
const write = (
  input: { question?: string; choices?: z.output<typeof NEW_CHOICES> | null; snippets?: QuestionSnippets | null },
  makeId: () => string,
) => ({
  fields: {
    ...(input.question === undefined ? {} : { question: input.question }),
    ...(input.snippets === undefined ? {} : { snippets: input.snippets ?? undefined }),
    ...(input.choices === undefined
      ? {}
      : { choices: input.choices === null ? undefined : choicesWithIds(input.choices, makeId) }),
  },
})

export const pageFieldsInput: { add: PageFieldsWay; update: PageFieldsWay } = {
  add: pageFieldsWay({
    args: z.strictObject({
      question: QUESTION_TEXT.describe("The question"),
      choices: NEW_CHOICES.optional(),
      snippets: SNIPPETS.optional(),
    }),
    write: (_page, input, makeId) => write(input, makeId),
  }),
  update: pageFieldsWay({
    args: z.strictObject({
      question: QUESTION_TEXT.describe("The question").optional(),
      choices: NEW_CHOICES.nullable()
        .describe("The choices, replacing them (new ids are given); null removes them")
        .optional(),
      snippets: SNIPPETS.nullable().describe("The snippets, replacing them; null removes them").optional(),
    }),
    write: (_page, input, makeId) => write(input, makeId),
  }),
}
