// テストで組む入口 matomezu/testing: 開発者プロジェクトのテストが、ビルトインプラグインと自分のプラグインでインスタンスを作り、UI マッピングを決めて描くのに使うもの。プラグインのコードは読まない（プラグイン API ではない）。
// 作ったインスタンスは、起動したときのホストと同じく書庫を 1 度整える（足りないシステムフォルダを足す。store/settle.ts）

import { BUILTIN } from "../plugins"
import { BUILTIN_UI as SCREEN_UI } from "../plugins/ui"

export { stagePlacesOf, withStagePlaces } from "../core/address"
export { BUILTIN, BUILTIN_CONTROL_CENTER } from "../plugins"
export { DEFAULT_LAYOUT } from "../plugins/ui"
export { WINDOW_PLACE } from "../store/plugin-state"
export { createSettledMatomezu as createMatomezu } from "../store/settle"
export { openedIn } from "../store/store"
export { DialogViewScope } from "../ui/dialog-view-scope"
export { defineLayout, placeAdded } from "../ui/layout"
export { MatomezuProvider } from "../ui/store-context"
export { WindowRoot } from "../ui/WindowRoot"
export { takeStoppedViews } from "./stopped-views"

// ビルトインプラグインの見た目の並び。画面の並びは言語パックの訳を使うときに読み込むので、テストには全部の訳を入れて渡す
export const BUILTIN_UI = SCREEN_UI.map(p => {
  const full = BUILTIN.find(b => b.id === p.id)
  return full && "languages" in full ? { ...p, languages: full.languages } : p
}) as unknown as typeof SCREEN_UI
