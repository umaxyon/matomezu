// サービスアイコン: 配布元の決めた絵（base の列挙 service-icon の値）と、足元に折り返すキャプションを持つシェイプ。
// 絵は変えずに見せるので色の項目を持たず、ピクトは一辺 side の正方形で、大きさを変えても縦横の比を保つ。
// 配置と大きさの決まりはほかのシェイプと同じ（base の figureLayout）
import { z } from "zod"
import { SHOWN_KINDS, type ShapeAddArgs, type ShapeEditArgs } from "../../../plugin-api"
import {
  ART_LOOK,
  enumRef,
  figureLayout,
  minWrap,
  NO_SERVICE_ICON,
  richText,
  SERVICE_ICON,
  type ServiceIcon,
} from "../../base"
import { kit } from "./kit"

const SIDE = 64 // ピクトの一辺の既定（px）

const PropsSchema = z
  .strictObject({
    icon: enumRef(SERVICE_ICON.id),
    caption: richText("Caption under the icon, drawn in bold and wrapped to the width.", "rich").default(""),
    side: z
      .number()
      .min(ART_LOOK.minFigure)
      .default(SIDE)
      .describe("The side of the square the icon is drawn in (px)."),
  })
  .describe(
    "An official icon of a cloud service with a caption under it. The icon keeps its own colors and proportions. Give the service's name (or its role) as the caption",
  )
export type ServiceIconProps = z.infer<typeof PropsSchema>

const square = (side: number) => ({ w: side, h: side })

// 置いたサービスアイコンのピクトと字の配置（wrap は置いた w。無ければ既定の幅）
export const serviceIconLayout = (props: Pick<ServiceIconProps, "side" | "caption">, wrap?: number) =>
  figureLayout({ figure: square(props.side), wrap: wrap ?? ART_LOOK.maxW, caption: props.caption, align: "center" })

// ピクトの大きさ size に一番近い正方形の一辺。幅と高さのうち、今の一辺 side から大きく動いたほうに合わせる
export const sideFrom = (side: number, size: { w: number; h: number }): number => {
  const next = Math.abs(size.w - side) >= Math.abs(size.h - side) ? size.w : size.h
  return Math.max(ART_LOOK.minFigure, Math.round(next))
}

export const ADD_DIALOG = kit.defineDialogWith<ShapeAddArgs>()({
  id: "service-icon-add",
  title: "Add service icon",
  content: a => ({ kind: SHOWN_KINDS.page, id: a.page }),
})
export const EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "service-icon-edit",
  title: "Edit service icon",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})

export const SERVICE_ICON_SHAPE = kit.defineShape({
  id: "shape-service-icon",
  kind: "shape",
  version: 1,
  title: "Service icon",
  capabilities: [
    "connectable",
    "resizable",
    "@matomezu/slide:on-slide",
    "@matomezu/slide:scales",
    "@matomezu/base:art",
  ],
  captionProp: "caption",
  toolbox: "panel",
  props: PropsSchema,
  size: serviceIconLayout({ side: SIDE, caption: "" }).size,
  min: { w: ART_LOOK.minW, h: 2 * ART_LOOK.padY + ART_LOOK.minFigure },
  sizeOf: s => serviceIconLayout(s.props, s.w).size,
  captionWidth: s => minWrap(square(s.props.side)),
  captionHeight: s => serviceIconLayout(s.props, s.w).size.h,
  stretch: "width",
  figureOf: s => ({ rect: serviceIconLayout(s.props, s.w).figure, align: "center" }),
  resizedFigure: (s, size) => ({ ...s, props: { ...s.props, side: sideFrom(s.props.side, size) } }),
  // AI に見せる重なりが見る、キャプションの字の在る所
  partRectsOf: s => {
    const { text, lines } = serviceIconLayout(s.props, s.w)
    return lines.length > 0 ? [{ part: "caption", rect: text }] : []
  },
  // AI に見せる語の途中の折り返しが見る、キャプションの描いた行
  shownLinesOf: s => [{ part: "caption", lines: serviceIconLayout(s.props, s.w).lines }],
  placingProps: { icon: NO_SERVICE_ICON }, // 絵はダイアログで選ぶ
  dialogs: { add: ADD_DIALOG.id, edit: EDIT_DIALOG.id },
  aiPaint: { roles: { text: "var(--art-text)" } },
  tokens: [],
  borrowedTokens: ["@matomezu/base:art-text"],
})

// 絵を was から now に替えたときのキャプション: 前の絵の呼び名のまま（まだ選んでいなければ空のまま）なら新しい呼び名に、書き換えてあれば残す
export const captionOnPick = (caption: string, was: ServiceIcon | typeof NO_SERVICE_ICON, now: ServiceIcon): string =>
  caption === (was === NO_SERVICE_ICON ? "" : was.name) ? now.name : caption
