// スライドのページの道具: base の選択（描画シェイプを選んで動かす）と、base のハンド（紙をずらして見る）と、base の鳥（押した物を AI に伝える）の組
import { kit } from "./kit"

export const SLIDE_TOOLS = kit.defineToolSet({
  id: "slide",
  tools: ["@matomezu/base:select", "@matomezu/base:hand", "@matomezu/base:bird"],
  places: "@matomezu/base:select",
})
