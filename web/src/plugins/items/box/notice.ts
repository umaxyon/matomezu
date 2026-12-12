// 注意書き: 文字の色（成功・情報・注意・誤り、プラグインが足した色）の帯と薄い塗りで目立たせる文の形。文字の色を持たなければ、灰色の帯と塗りで絵の無い注意書き（色なし）。
// 項目は文字の色の名前（textColor。本文に書く色の名前と同じ）・題（1 行。省ける）・本文（文字の装飾を読む）。文字の色を持てば、題の頭（題が無ければ本文の頭）に文字の色の絵を置く。
// 幅は利用者が変え、高さは中身から決まる（notice-size.ts）。線はつなげる。子は持てない。形は使われる所を知らない（使うかはページのタイプが選ぶ）
import { z } from "zod"
import type { ShapeEditArgs } from "../../../plugin-api"
import { SHOWN_KINDS } from "../../../plugin-api"
import { bodyText, captionBodyLabel, richText, textColorId, textColorVarName } from "../../base"
import { kit } from "./kit"
import {
  NOTICE_MIN_W,
  NOTICE_W,
  type NoticeContent,
  noticeCaptionWidth,
  noticeShownLines,
  noticeSize,
  noticeTextRects,
  noticeTruncated,
} from "./notice-size"

// 色なしの帯と絵の色（文字の色を持たない、または読めない色の名前の注意書き）と、注意書きの字の色
const NOTICE_TOKENS = [
  { id: kit.name("notice-plain"), value: "#6b7280" },
  { id: kit.name("notice-text"), fallback: "text" },
] as const

// 編集のダイアログ。開いたステージのブックの、ページ page の注意書き item を書き換える
export const NOTICE_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "notice-edit",
  title: "Edit notice",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})

const NoticePropsSchema = z
  .strictObject({
    textColor: z
      .string()
      .min(1)
      .optional()
      .describe(
        "The text color that colors the notice, written as in rich text (success, info, warn, error, or a plugin's text color id). Without it, a plain gray notice with no mark",
      ),
    caption: richText("Title, one line drawn in bold before the body; may be empty.", "rich").default(""),
    body: bodyText().default(""),
  })
  .describe(
    "A notice: a short text set off by a band and a light fill in a text color, with that color's mark before the title (or before the body when there is no title). Its width is yours to set; its height follows its text",
  )
export type NoticeProps = z.infer<typeof NoticePropsSchema>

// 帯の色の CSS 変数（--notice-band）: 文字の色の値（ステージがブックの要素に置く変数。読めない色の名前なら色なし）か、色なし
export const noticeVars = (textColor: string | undefined): Record<string, string> => ({
  "--notice-band":
    textColor === undefined
      ? "var(--notice-plain)"
      : `var(${textColorVarName(textColorId(textColor))}, var(--notice-plain))`,
})

// 並べる中身（大きさの計算に渡す形）
export const noticeContent = (props: NoticeProps): NoticeContent => ({
  caption: props.caption,
  body: props.body,
  marked: props.textColor !== undefined,
})

export const NOTICE = kit.defineShape({
  id: "shape-notice",
  kind: "shape",
  version: 1,
  title: "Notice",
  capabilities: ["connectable", "resizable"],
  captionProp: "caption", // 題（変わったら見える幅まで広げる）
  toolbox: true,
  props: NoticePropsSchema,
  size: noticeSize(noticeContent({ caption: "", body: "" }), NOTICE_W),
  min: { w: NOTICE_MIN_W, h: noticeSize(noticeContent({ caption: "", body: "" }), NOTICE_MIN_W).h },
  sizeOf: s => noticeSize(noticeContent(s.props), s.w),
  // 題で広げる幅と、行が増えたら縦に広げる高さ（項目を変えたあとの高さは、紙が sizeOf から写す）
  captionWidth: s => noticeCaptionWidth(noticeContent(s.props)),
  captionHeight: s => noticeSize(noticeContent(s.props), s.w).h,
  stretch: "width",
  // 文字が全部は出ない所（題）と、AI に見せる重なりが見る字の在る所
  truncatedOf: (s, size) => noticeTruncated(noticeContent(s.props), size),
  partRectsOf: (s, size) => noticeTextRects(noticeContent(s.props), size),
  shownLinesOf: (s, size) => noticeShownLines(noticeContent(s.props), size), // AI に見せる語の途中の折り返しが見る、本文の描いた行
  // 名前は題、無ければ本文の最初の行
  labelOf: s => captionBodyLabel(s.props),
  search: {
    piecesOf: s => [
      { piece: "caption", text: s.props.caption, marks: "rich" as const },
      { piece: "body", text: s.props.body, marks: "rich-heads" as const },
    ],
    props: ["caption", "body"],
  },
  dialogs: { edit: NOTICE_EDIT_DIALOG.id },
  // AI に見せる描いた色は字だけ（帯と塗りの色は文字の色の値で、ブックの要素の変数から描くので、色の名前 textColor を見る）
  aiPaint: { roles: { text: "var(--notice-text)" } },
  tokens: NOTICE_TOKENS,
})
