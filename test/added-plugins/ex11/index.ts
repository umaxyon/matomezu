// ex11: 自分の列挙を宣言し、ほかのプラグイン（ディレクトリ構成図）が宣言した列挙にも値を足す追加プラグイン。中身のアイコンに「レビュー」を足し、フォルダとファイルに付けられるようにする（絵は ui で結ぶ）
import { definePlugin, z } from "matomezu"
import { kit } from "./kit"

// 自分の列挙（宣言）と、その値を足す
export const LEVEL = kit.defineEnum({
  id: "level",
  title: "level",
  aiDescription: "Levels of a review.",
  value: z.strictObject({ weight: z.number() }),
})
export const LEVEL_LOW = kit.defineEnumValue({
  id: "level-low",
  enum: LEVEL.id,
  title: "low",
  aiDescription: "A light review.",
  data: { weight: 1 },
})

// ほかのプラグインの列挙に値を足す
export const ICON_REVIEW = kit.defineEnumValue({
  id: "icon-review",
  enum: "@matomezu/dir:node-icon",
  title: "review",
  aiDescription: "Something waiting for a review.",
  data: { kinds: ["folder", "file"] },
})

export const EX11 = definePlugin(kit.plugin({ enums: [LEVEL], enumValues: [LEVEL_LOW, ICON_REVIEW] }))

export default EX11

declare module "matomezu/catalog" {
  interface EnumTable {
    "ex11:level": typeof LEVEL
  }
  interface EnumValueTable {
    "ex11:level-low": typeof LEVEL_LOW
    "ex11:icon-review": typeof ICON_REVIEW
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
