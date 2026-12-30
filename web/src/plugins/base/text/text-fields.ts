// キャプションと本文を持つ形（データのアイテムとリストの行）が共に持つ文字の項目と、文字の寸法: キャプション・区切り線・本文と、キャプションと本文の寄せ（文字の寸法と本文の形は、箱のブロックも使う）。
// 文字の幅と折り返しは text.ts で計算する（画面でも常駐でも同じ行になる）
import { z } from "zod"
import { graphemes } from "./graphemes"
import { joinedRich, plainOf, type RichMarks } from "./rich"
import { type Font, SLACK, textWidth } from "./text"

// 文の寄せ（左・中央・右）
export const AlignSchema = z.enum(["left", "center", "right"])
export type Align = z.infer<typeof AlignSchema>

export const BODY_MAX = 2000 // 本文の字数の上限
export const PLACE_CAPTION = 20 // 置いたときに幅を取るキャプションの字の数の上限（超えた分は … で切れる）
export const PLACE_LINES = 5 // 置いたときに見せる本文の行の数の上限

// 文字の寸法（px。どのテーマでも同じ）
export const TEXT_LOOK = {
  padX: 8, // キャプションの左右の余白
  padY: 4, // キャプションの上下の余白
  line: 18, // 1 行の高さ
  ruleGap: 3, // 区切り線の上下の間（線は 1px）
  caption: { size: 13, weight: 700 } satisfies Font,
  body: { size: 13, weight: 400 } satisfies Font,
} as const
// 区切り線とその上下の間の高さ
export const BLOCK_RULE = 2 * TEXT_LOOK.ruleGap + 1

// 文字の装飾を読む文字の形（何の文字かを lead に書き、読む装飾 marks の書き方を AI に見せる。文字の装飾を読む所が共に使う）。
// marks が rich-heads なら、行頭の点・番号も読む（何行も書ける本文）
export const richText = (lead: string, marks: RichMarks) =>
  z
    .string()
    .describe(
      marks === "rich-heads"
        ? `${lead} **bold** makes it bold, ==marked== draws a marker under it and {name:text} colors it with a text color (name from textColors, such as {warn:text}); a line that starts with "- " is a bullet and one that starts with a number, a period and a space (such as "1. ") is numbered, drawn with the number as written (one level, no nesting). Unpaired marks stay as they are, and a \\ before *, =, {, } or \\ keeps that character as it is, as does "\\- " or "1\\. " at the start of a line. Other Markdown (headings, tables, links) is not read: it shows as written`
        : `${lead} **bold** makes it bold, ==marked== draws a marker under it and {name:text} colors it with a text color (name from textColors, such as {warn:text}); unpaired marks stay as they are, and a \\ before *, =, {, } or \\ keeps that character as it is. Other Markdown (headings, lists, tables, links) is not read: it shows as written`,
    )

// 本文の形（本文を持つ形とページのタイプが共に使う）
export const bodyText = () => richText("Text with line breaks.", "rich-heads").max(BODY_MAX)

// 文字の項目の形（既定を付ける前）。使う側が既定を付ける（キャプションの寄せの既定は形ごとに違う）
const textFields = () => ({
  caption: richText("Caption, one line drawn in bold.", "rich"),
  rule: z.boolean(), // キャプションの下の区切り線（本文が無くても引くかは形ごと。リストの行は本文があるときだけ）
  body: bodyText(),
  captionAlign: AlignSchema, // キャプションの寄せ
  bodyAlign: AlignSchema, // 本文の寄せ
})
type TextFields = ReturnType<typeof textFields>

// 文字の項目に既定を付けた形（キャプションの寄せの既定は captionAlign、区切り線は rule、本文は左）
export const textProps = (captionAlign: Align, rule: boolean) => {
  const f = textFields()
  return {
    caption: f.caption.default(""),
    rule: f.rule.default(rule),
    body: f.body.default(""),
    captionAlign: f.captionAlign.default(captionAlign),
    bodyAlign: f.bodyAlign.default("left"),
  }
}

// 書いた項目だけを変える形（書かなければそのまま、null は消して既定に戻す）
export const textPatch = (): { [K in keyof TextFields]: z.ZodOptional<z.ZodNullable<TextFields[K]>> } => {
  const f = textFields()
  return {
    caption: f.caption.nullable().optional(),
    rule: f.rule.nullable().optional(),
    body: f.body.nullable().optional(),
    captionAlign: f.captionAlign.nullable().optional(),
    bodyAlign: f.bodyAlign.nullable().optional(),
  }
}

// 足すときの形（書かなかった項目は既定）
export const textNew = (): { [K in keyof TextFields]: z.ZodOptional<TextFields[K]> } => {
  const f = textFields()
  return {
    caption: f.caption.optional(),
    rule: f.rule.optional(),
    body: f.body.optional(),
    captionAlign: f.captionAlign.optional(),
    bodyAlign: f.bodyAlign.optional(),
  }
}

// キャプション（文字の装飾を読む。改行は空白にしてつなぐ）を … で切らずに 1 行で出す文字の幅（px。余白は含まない。太字の幅で測り、切り上げる）
export const captionFullWidth = (caption: string): number =>
  Math.ceil(textWidth(plainOf(joinedRich(caption, "rich")), TEXT_LOOK.caption) - SLACK)

// キャプションが、幅 width（px。余白は含まない）の 1 行に収まらず … で切れるか
export const captionTruncated = (caption: string, width: number): boolean =>
  textWidth(plainOf(joinedRich(caption, "rich")), TEXT_LOOK.caption) > width + SLACK

// キャプション（文字の装飾を読む）が PLACE_CAPTION 字まで切れずに見える文字の幅（超えるなら、その字数と … の幅。余白は含まない）。
// キャプションは太字で描くので、装飾を外した字を太字の幅で測る
export function captionTextWidth(caption: string): number {
  const plain = plainOf(joinedRich(caption, "rich"))
  const chars = graphemes(plain)
  const shown = chars.length > PLACE_CAPTION ? `${chars.slice(0, PLACE_CAPTION).join("")}…` : plain
  return Math.ceil(textWidth(shown, TEXT_LOOK.caption))
}
