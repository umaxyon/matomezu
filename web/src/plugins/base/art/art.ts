// シェイプ（用語集。コードでは art）を作る部品: 絵（Picture）を渡すと、その絵と足元に折り返すキャプションを持つ形と、その追加のダイアログを、渡したプラグインの物として作る。
// 項目はキャプションと色（代表色の名前か #rrggbb。無ければテーマの絵の色）と、ピクトの大きさ（無ければピクトの決まった大きさ）。
// 置いた w はテキスト最大幅（無ければ 160px）で、描く大きさはピクトと字から決まる（size.ts の figureLayout。枠は字とピクトに合わせて狭まる）。
// ツールボックスではシェイプパネルに並べる。置くときは絵ごとの追加のダイアログでキャプションと色を聞いてから置き、中身は base の 1 つの編集のダイアログで変える。
// 線は絵のふちにつなぐ（押し合いと避けは、絵とキャプションを合わせた枠で見る）。作った形はケイパビリティ @matomezu/base:art を持ち、図面などはこれでシェイプを選ぶ。
// 色は base のシェイプのテーマキー（ART_TOKENS）を名指して（borrowedTokens）塗る
import { z } from "zod"
import { SHOWN_KINDS } from "../../../core/annotation"
import type { ItemDef, ShapeAddArgs, ShapeData, ShapeEditArgs } from "../../../core/def/item"
import type { Size } from "../../../core/geom"
import type { MessageMap } from "../../../core/i18n/messages"
import type { PluginKit } from "../../../store/kit"
import { kit } from "../kit"
import { richText } from "../text/text-fields"
import { ColorSchema } from "../utils/color"
import { paintVars } from "./paint"
import type { Picture } from "./picture"
import { ART_LOOK, type FigureLayout, figureLayout, minWrap } from "./size"

export const ART_FILL = { id: kit.name("art-fill"), fallback: "fill" } as const
// どのシェイプも共通のテーマキー（base が持つ。シェイプは名指して（borrowedTokens）自分の物と同じに --art-fill などで読む）
export const ART_TOKENS = [
  ART_FILL,
  { id: kit.name("art-line"), value: "#5f5f6b" }, // 絵の線と印
  { id: kit.name("art-text"), fallback: "text" }, // キャプションと、色の無いスティックマン
] as const

// ピクトの大きさ（px。縦と横を別に変えられる）
export const FigureSizeSchema = z
  .strictObject({ w: z.number().min(ART_LOOK.minFigure), h: z.number().min(ART_LOOK.minFigure) })
  .describe("The size of the picture (px), its width and height set apart.")

const ArtPropsSchema = z.strictObject({
  caption: richText("Caption under the picture, drawn in bold and wrapped to the width.", "rich").default(""),
  color: ColorSchema.optional(), // 絵の色（代表色の名前か #rrggbb。無ければテーマの絵の色）
  figure: FigureSizeSchema.optional(), // ピクトの大きさ（無ければピクトの決まった大きさ）
})
const FacingArtPropsSchema = ArtPropsSchema.extend({
  facing: z
    .enum(["right", "left"])
    .optional()
    .describe("The way the picture faces, as seen on the page (right when left out)."),
})
export type ArtProps = z.infer<typeof FacingArtPropsSchema>

// シェイプが持つケイパビリティ（並びの型のまま持たせ、ページの型がケイパビリティの印からシェイプの id を引けるようにする。core/schema/book.ts）
// 形だけの並び（slide）にも置け（回せない）、slide で中身ごと拡大して描ける
const ART_CAPABILITIES = [
  "connectable",
  "resizable",
  kit.name("on-slide"),
  kit.name("scales"),
  kit.name("art"),
] as const

// シェイプか（ケイパビリティ @matomezu/base:art を持つ形。どのプラグインが作った物も）
export const isArt = (def: Pick<ItemDef, "capabilities">): boolean => def.capabilities.includes(kit.name("art"))

// 編集のダイアログ（どのシェイプも同じ）
export const ART_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "art-edit",
  title: "Edit picture",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})

// ピクトの大きさ size を、絵の一番小さい大きさより小さくせず、px に丸めた物
export const figureSized = (size: Size): Size => ({
  w: Math.max(ART_LOOK.minFigure, Math.round(size.w)),
  h: Math.max(ART_LOOK.minFigure, Math.round(size.h)),
})

// 置いたシェイプのピクトと字の配置に使う項目（figure は変えたピクトの大きさ）
type FigureProps = { figure?: Size; caption?: string }

// 置いたシェイプのピクトと字の配置（natural はピクトの決まった大きさ、wrap は置いた w。無ければ既定の幅）
export const artLayout = (natural: Size, props: FigureProps, wrap?: number) =>
  figureLayout({
    figure: props.figure ?? natural,
    wrap: wrap ?? ART_LOOK.maxW,
    caption: props.caption ?? "",
    align: "center",
  })

// ピクトとキャプションを持つシェイプの定義のうち、大きさと配置の所。layout は項目の値と、置いた w（無ければ既定の幅）からの配置（figureLayout の結果）、start は置くときの項目の値。
// ピクトの大きさの変え方 resizedFigure は、形の側に書く
export function figureParts<P>(layout: (props: P, wrap: number) => FigureLayout, start: NoInfer<P>) {
  type Placed = { props: P; w?: number }
  const of = (s: Placed) => layout(s.props, s.w ?? ART_LOOK.maxW)
  return {
    size: of({ props: start }).size,
    // 一番小さい大きさは、ピクトを一番小さくしたとき（ピクトの大きさを変えると、枠の幅と高さも絵から決まる）
    min: { w: ART_LOOK.minW, h: 2 * ART_LOOK.padY + ART_LOOK.minFigure },
    sizeOf: (s: Placed) => of(s).size,
    // キャプションで幅は広げず（折り返す）、行が増えたら縦に広げる（項目を変えたあとの高さは、紙が sizeOf から写す）
    captionWidth: (s: Placed) => minWrap(of(s).figure),
    captionHeight: (s: Placed) => of(s).size.h,
    stretch: "width" as const,
    figureOf: (s: Placed) => ({ rect: of(s).figure, align: "center" as const }),
    // AI に見せる重なりが見る、キャプションの字の在る所
    partRectsOf: (s: Placed) => {
      const { text, lines } = of(s)
      return lines.length > 0 ? [{ part: "caption", rect: text }] : []
    },
    // AI に見せる語の途中の折り返しが見る、キャプションの描いた行
    shownLinesOf: (s: Placed) => [{ part: "caption", lines: of(s).lines }],
  }
}

// シェイプ 1 つの定義と、その追加のダイアログ（置くピクトはツールボックスで決まっているので、絵ごとに 1 つ）。
// owner は作るプラグインの定義の関数の組、name は絵の名前（形の id は shape-<name>、追加のダイアログは <name>-add）、title は owner の文言の短い鍵
export function defineArt<
  const P extends string,
  M extends MessageMap,
  const Name extends string,
  const Title extends keyof M & string,
>(owner: PluginKit<P, M>, name: Name, title: Title, picture: Picture) {
  // 追加のダイアログの題は、シェイプの題（owner の文言）
  const add = owner.defineDialogWith<ShapeAddArgs>()({
    id: `${name}-add`,
    title,
    content: a => ({ kind: SHOWN_KINDS.page, id: a.page }),
  })
  const item = owner.defineShape({
    id: `shape-${name}`,
    kind: "shape",
    version: 1,
    title,
    capabilities: ART_CAPABILITIES,
    captionProp: "caption",
    toolbox: "panel",
    // 向きを選べない絵では、向きの項目を断る（型は、どのシェイプも同じに扱えるように、向きの項目を持つ物にそろえる）
    props: picture.facings ? FacingArtPropsSchema : (ArtPropsSchema as unknown as typeof FacingArtPropsSchema),
    picture,
    ...figureParts((p: ArtProps, wrap) => artLayout(picture.size, p, wrap), { caption: "" }),
    resizedFigure: (s, size) => ({ ...s, props: { ...s.props, figure: figureSized(size) } }),
    dialogs: { add: add.id, edit: ART_EDIT_DIALOG.id },
    // AI に見せる描いた色（ビューの CSS と同じ変数。色を当てたときの上書きは paint.ts）
    aiPaint: {
      roles: { fill: "var(--art-fill)", text: "var(--art-text)", line: "var(--art-line)" },
      vars: s => paintVars(picture, s.props.color),
    },
    tokens: [],
    borrowedTokens: ART_TOKENS.map(t => t.id),
  })
  return { item, add, picture }
}

declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    picture?: Picture // defineArt で作ったシェイプの絵（編集のダイアログが、向きを選べるかと絵の色を読む）
  }
  interface CapabilityTable {
    "@matomezu/base:art": true // シェイプ（図面などが items.allowed のケイパビリティの印で選ぶ）
  }
}
