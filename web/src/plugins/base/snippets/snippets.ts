// スニペット: AI が利用者に写させる文の並び。文字どおりに見せて写すので、trim せず、\n も改行にしない。
// 字数の上限は、AI が書くときに受ける形だけに付け、データの形には付けない（上限より長い文を持つデータも読める）
import { z } from "zod"
import { textUpTo } from "../utils/text-up-to"

export const MAX_SNIPPETS = 5
export const MAX_SNIPPET_LENGTH = 500

const TEXT = z.string().refine(t => t.trim() !== "", "a snippet must not be blank")
const SHAPE = {
  text: TEXT,
  label: z
    .string()
    .trim()
    .min(1)
    .describe("A short heading shown above it, to tell snippets apart (such as where it is pasted)")
    .optional(),
}

// データの形。id の無いスニペットもある（それには、鳥ツールで付けられない）
export const SnippetsSchema = z
  .array(z.strictObject({ ...SHAPE, id: z.string().min(1).optional() }))
  .min(1)
  .max(MAX_SNIPPETS)
export type Snippets = z.output<typeof SnippetsSchema>

// AI が書くときに受ける形。tooLong は長すぎるときの断りの文、description は並びの説明（説明の書き先は置く所で違うので、使う側が渡す）
export const snippetsInput = ({ tooLong, description }: { tooLong: string; description: string }) =>
  z
    .array(
      z.strictObject({
        ...SHAPE,
        text: textUpTo(TEXT, MAX_SNIPPET_LENGTH, tooLong).describe(
          `Only the text the user pastes, exactly as written (kept as it is: a \\n stays a backslash and n), at most ${MAX_SNIPPET_LENGTH} characters`,
        ),
      }),
    )
    .min(1)
    .max(MAX_SNIPPETS)
    .describe(description)
