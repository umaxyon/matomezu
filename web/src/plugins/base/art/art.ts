// シェイプ（用語集。コードでは art）を作る部品: 絵（Picture）を渡すと、その絵と足元に折り返すキャプションを持つ形と、その追加のダイアログを、渡したプラグインの物として作る。
// 項目はキャプションと色（代表色の名前か #rrggbb。無ければテーマの絵の色）。大きさは幅だけを利用者が変え、高さは中身から決まる（size.ts）。
// ツールボックスではシェイプパネルに並べる。置くときは絵ごとの追加のダイアログでキャプションと色を聞いてから置き、中身は base の 1 つの編集のダイアログで変える。
// 線は絵とキャプションを合わせた四角のふちにつなぐ。作った形はケイパビリティ @matomezu/base:art を持ち、図面などはこれでシェイプを選ぶ。
// 色は base のシェイプのテーマキー（ART_TOKENS）を名指して（borrowedTokens）塗る
import { z } from "zod"
import { SHOWN_KINDS } from "../../../core/annotation"
import type { ItemDef, ShapeAddArgs, ShapeEditArgs } from "../../../core/def/item"
import type { MessageMap } from "../../../core/i18n/messages"
import type { PluginKit } from "../../../store/kit"
import { kit } from "../kit"
import { richText } from "../text/text-fields"
import { ColorSchema } from "../utils/color"
import { paintVars } from "./paint"
import type { Picture } from "./picture"
import { ART_LOOK, artSize, captionRect, minWidth } from "./size"

export const ART_FILL = { id: kit.name("art-fill"), fallback: "fill" } as const
// どのシェイプも共通のテーマキー（base が持つ。シェイプは名指して（borrowedTokens）自分の物と同じに --art-fill などで読む）
export const ART_TOKENS = [
  ART_FILL,
  { id: kit.name("art-line"), value: "#5f5f6b" }, // 絵の線と印
  { id: kit.name("art-text"), fallback: "text" }, // キャプションと、色の無いスティックマン
] as const

const ArtPropsSchema = z.strictObject({
  caption: richText("Caption under the picture, drawn in bold and wrapped to the width.", "rich").default(""),
  color: ColorSchema.optional(), // 絵の色（代表色の名前か #rrggbb。無ければテーマの絵の色）
})
export type ArtProps = z.infer<typeof ArtPropsSchema>

// シェイプが持つケイパビリティ（並びの型のまま持たせ、ページの型がケイパビリティの印からシェイプの id を引けるようにする。core/schema/book.ts）
// 形だけの並び（slide）にも置ける（回せない）
const ART_CAPABILITIES = ["connectable", "resizable", "@matomezu/slide:on-slide", kit.name("art")] as const

// シェイプか（ケイパビリティ @matomezu/base:art を持つ形。どのプラグインが作った物も）
export const isArt = (def: Pick<ItemDef, "capabilities">): boolean => def.capabilities.includes(kit.name("art"))

// 編集のダイアログ（どのシェイプも同じ）
export const ART_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "art-edit",
  title: "Edit picture",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})

// シェイプ 1 つの定義と、その追加のダイアログ（置く絵はツールボックスで決まっているので、絵ごとに 1 つ）。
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
    props: ArtPropsSchema,
    size: artSize(picture, "", undefined),
    min: { w: minWidth(picture), h: 2 * ART_LOOK.padY + picture.size.h },
    sizeOf: s => artSize(picture, s.props.caption, s.w),
    // キャプションで幅は広げず（折り返す）、行が増えたら縦に広げる（項目を変えたあとの高さは、紙が sizeOf から写す）
    captionWidth: () => minWidth(picture),
    captionHeight: s => artSize(picture, s.props.caption, s.w).h,
    stretch: "width",
    // AI に見せる重なりが見る、キャプションの字の在る所
    partRectsOf: (s, size) => {
      const rect = captionRect(picture, s.props.caption, size)
      return rect ? [{ part: "caption", rect }] : []
    },
    dialogs: { add: add.id, edit: ART_EDIT_DIALOG.id },
    // AI に見せる描いた色（ビューの CSS と同じ変数。色を当てたときの上書きは paint.ts）
    aiPaint: {
      roles: { fill: "var(--art-fill)", text: "var(--art-text)", line: "var(--art-line)" },
      vars: s => paintVars(s.props.color),
    },
    tokens: [],
    borrowedTokens: ART_TOKENS.map(t => t.id),
  })
  return { item, add, picture }
}

declare module "../../../core/catalog" {
  interface CapabilityTable {
    "@matomezu/base:art": true // シェイプ（図面などが items.allowed のケイパビリティの印で選ぶ）
  }
}
