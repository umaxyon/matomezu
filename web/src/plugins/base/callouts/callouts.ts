// コールアウト: AI が利用者に見せて目立たせる、題と種類の付いた文の並び（写させない）。種類は色なし plain・情報 info・注意 warn で、2 つまで、同じ種類は 1 つだけ。
// 字数の上限は、AI が書くときに受ける形だけに付け、データの形には付けない（上限より長い文を持つデータも読める）
import { z } from "zod"
import { textUpTo } from "../utils/text-up-to"

const CALLOUT_KINDS = ["plain", "info", "warn"] as const
export type CalloutKind = (typeof CALLOUT_KINDS)[number]
export const MAX_CALLOUTS = 2
export const MAX_CALLOUT_TITLE_LENGTH = 60
// 文の字数の上限: 色なしは長めに、種類付きは短く
export const MAX_CALLOUT_TEXT_LENGTH: Readonly<Record<CalloutKind, number>> = { plain: 300, info: 200, warn: 200 }

const TEXT = z.string().trim().min(1)

// 種類が重ならない
const distinctKinds = (callouts: readonly { kind: CalloutKind }[]): boolean =>
  new Set(callouts.map(c => c.kind)).size === callouts.length
const KINDS_TWICE = "two callouts have the same kind"

// データの形。id の無いコールアウトもある（それには、鳥ツールで付けられない）
export const CalloutsSchema = z
  .array(
    z.strictObject({
      id: z.string().min(1).optional(),
      kind: z.enum(CALLOUT_KINDS),
      title: z.string().trim().min(1),
      text: TEXT,
    }),
  )
  .min(1)
  .max(MAX_CALLOUTS)
  .refine(distinctKinds, KINDS_TWICE)
export type Callouts = z.output<typeof CalloutsSchema>

// AI が書くときに受ける形。tooLong は長すぎるときに勧める事、description は並びの説明（長い説明の書き先は置く所で違うので、使う側が渡す）
export const calloutsInput = ({ tooLong, description }: { tooLong: string; description: string }) =>
  z
    .array(
      z
        .strictObject({
          kind: z
            .enum(CALLOUT_KINDS)
            .describe(
              `plain: no color (text up to ${MAX_CALLOUT_TEXT_LENGTH.plain} characters); info: something to know (up to ${MAX_CALLOUT_TEXT_LENGTH.info}); warn: something to take care of (up to ${MAX_CALLOUT_TEXT_LENGTH.warn})`,
            ),
          title: textUpTo(
            z.string().trim().min(1),
            MAX_CALLOUT_TITLE_LENGTH,
            "the callout's title is too long: keep it a short heading",
          ).describe("A short heading shown at its top"),
          text: TEXT.describe("What it shows, in Markdown"),
        })
        .superRefine((c, ctx) => {
          const max = MAX_CALLOUT_TEXT_LENGTH[c.kind]
          if ([...c.text].length > max)
            ctx.addIssue({
              code: "custom",
              path: ["text"],
              message: `too long for a ${c.kind} callout (at most ${max} characters): ${tooLong}`,
            })
        }),
    )
    .min(1)
    .max(MAX_CALLOUTS)
    .refine(distinctKinds, KINDS_TWICE)
    .describe(description)
