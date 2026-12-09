// 凧のシェイプ: 絵（SVG の部品と塗り分け）を base の部品 defineArt に渡して作る。ケイパビリティ @matomezu/base:art を持つので、
// それを印で選ぶ図面に置け、シェイプパネルではビルトインの絵の後ろに並ぶ（フローチャートは id で選ぶので置けない）。
// 色は、部品が名指す base のシェイプのテーマキー（borrowedTokens）で、ビルトインの絵と同じに塗られる
import { defineArt } from "matomezu"
import { kit } from "./kit"

export const KITE = defineArt(kit, "kite", "kite", {
  size: { w: 40, h: 52 },
  parts: [
    ["body", "path", { d: "M20 2 36 20 20 38 4 20Z" }],
    ["light", "path", { d: "M20 2 36 20H4Z" }],
    ["line", "path", { d: "M20 2V38M4 20H36M20 38C14 44 26 46 20 50" }],
  ],
})
