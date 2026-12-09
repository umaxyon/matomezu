// スクラップボックス（形）: 図面に置く、スクラップ（base の ScrapSchema。指すページの id・見る範囲・倍率）を見せる枠の形。
// 項目はスクラップと、省ける枠線（line）で、置いた所のデータとして持つ（スクラップトレイのスクラップとはつながらない）。大きさは見る範囲 × 倍率で決まり、角のつまみを引くと、比を保ったまま倍率が変わる（辺のつまみは無い）。
// 枠線は、無ければテーマの線の色（テーマキー scrap-line）、"none" なら引かない、色（代表色の名前か #rrggbb）ならその色。
// 線はつなげる。子は持てない。ツールボックスには出さず、スクラップトレイから置く。形は使われる所を知らない（使うかはページのタイプが選ぶ）
import { z } from "zod"
import type { ShapeEditArgs } from "../../../plugin-api"
import { SHOWN_KINDS } from "../../../plugin-api"
import {
  ColorSchema,
  SCRAP_AREA_AI,
  SCRAP_SCALE_TOO_SMALL,
  ScrapSchema,
  scrapScaleFits,
  scrapScaleForWidth,
  scrapSize,
} from "../../base"
import { kit } from "./kit"
import { lineColor, NO_LINE } from "./paint"

const DEFAULT = { w: 240, h: 160 }
// つまみで縮められる一番小さい大きさ（つかめて、見分けられる大きさ）
const MIN = { w: 24, h: 24 }

// 枠線の色のテーマキー（テーマが決めなければ、紙の線の色）
export const SCRAP_LINE = { id: kit.name("scrap-line"), fallback: "paper-line" } as const

// 編集のダイアログ（見る範囲と倍率。開いている間、その形に編集ロックを掛ける）
export const SCRAP_BOX_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "scrap-box-edit",
  title: "Scrap settings",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})

export const SCRAP_BOX = kit.defineShape({
  id: "shape-scrap-box",
  kind: "shape",
  version: 1,
  title: "Scrap box",
  capabilities: ["connectable", "resizable", "@matomezu/slide:on-slide"], // 形だけの並び（slide）にも置ける（回せない）
  toolbox: false,
  scrapFrame: true,
  drawsFrom: s => [s.props.page],
  dialogs: { edit: SCRAP_BOX_EDIT_DIALOG.id },
  props: ScrapSchema.extend({ line: z.union([z.literal(NO_LINE), ColorSchema]).optional() })
    .refine(scrapScaleFits, SCRAP_SCALE_TOO_SMALL)
    .describe(
      `A view of a part of another page, drawn live from that page (nothing is copied): page is that page's id, area ${SCRAP_AREA_AI}; scale how much it is enlarged (1 is the same size; at least what makes the shorter side 24 pixels, or 1 for a smaller area). Its size is area × scale, so w and h are not kept: item-resize with w changes scale (the height follows). It shows No Data while the page does not exist. line is the border around it: without it the theme's line colour, "none" for no border, or a colour (a theme colour name or #rrggbb)`,
    ),
  size: DEFAULT,
  min: MIN,
  sizeOf: s => scrapSize(s.props),
  resizedTo: (s, size) => ({ ...s, props: { ...s.props, scale: scrapScaleForWidth(s.props.area, size.w) } }),
  stretch: "ratio",
  // AI に見せる描いた色（ビューと同じ枠線の色。引かない枠線は透けて紙の色）
  aiPaint: {
    roles: { line: "var(--scrap-line)" },
    vars: s => (s.props.line === undefined ? undefined : { "--scrap-line": lineColor(s.props.line) ?? "transparent" }),
  },
  tokens: [SCRAP_LINE],
})
