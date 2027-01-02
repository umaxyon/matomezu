// 鳥: マスコットの鳥（base の列挙 bird-kind の値）1 羽の止まった絵と、足元に折り返すキャプションを持つシェイプ。
// 色は配色（列挙 bird-palette の値）で選ぶので、色の項目は持たない。大きさと配置の決まりはほかのシェイプと同じ（base の figureParts）
import { z } from "zod"
import { SHOWN_KINDS, type ShapeAddArgs, type ShapeEditArgs } from "../../../plugin-api"
import {
  artLayout,
  BIRD_KIND,
  BIRD_KIND_TSUNAGIDORI,
  BIRD_PALETTE,
  enumRef,
  FACINGS,
  FigureSizeSchema,
  figureParts,
  figureSized,
  richText,
} from "../../base"
import { kit } from "./kit"

export const BIRD_SIZE = { w: 69, h: 52 } // ピクトの決まった大きさ（px。止まった鳥の絵の縦横の比）

const PropsSchema = z
  .strictObject({
    bird: enumRef(BIRD_KIND.id).describe("The kind of the bird."),
    palette: enumRef(BIRD_PALETTE.id).optional().describe("The colors of the bird (its own colors when left out)."),
    facing: z.enum(FACINGS).optional().describe("The way the bird faces, as seen on the page (front when left out)."),
    caption: richText("Caption under the bird, drawn in bold and wrapped to the width.", "rich").default(""),
    figure: FigureSizeSchema.optional(),
  })
  .describe("One of matomezu's mascot birds, holding a flag, with a caption under it")
export type BirdProps = z.infer<typeof PropsSchema>

// 置いた鳥のピクトと字の配置（wrap は置いた w。無ければ既定の幅）
export const birdLayout = (props: BirdProps, wrap?: number) => artLayout(BIRD_SIZE, props, wrap)

export const ADD_DIALOG = kit.defineDialogWith<ShapeAddArgs>()({
  id: "bird-add",
  title: "Add bird",
  content: a => ({ kind: SHOWN_KINDS.page, id: a.page }),
})
export const EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "bird-edit",
  title: "Edit bird",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})

export const BIRD_SHAPE = kit.defineShape({
  id: "shape-bird",
  kind: "shape",
  version: 1,
  title: "Bird",
  capabilities: ["connectable", "resizable", "@matomezu/base:on-slide", "@matomezu/base:scales", "@matomezu/base:art"],
  captionProp: "caption",
  toolbox: "panel",
  props: PropsSchema,
  ...figureParts(birdLayout, { bird: BIRD_KIND_TSUNAGIDORI.id, caption: "" }),
  resizedFigure: (s, size) => ({ ...s, props: { ...s.props, figure: figureSized(size) } }),
  placingProps: { bird: BIRD_KIND_TSUNAGIDORI.id }, // 鳥はダイアログで選ぶ
  dialogs: { add: ADD_DIALOG.id, edit: EDIT_DIALOG.id },
  aiPaint: { roles: { text: "var(--art-text)" } },
  tokens: [],
  borrowedTokens: ["@matomezu/base:art-text"],
})
