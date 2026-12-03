// 配置の画面の区画と「配置で見る」: Plugins の行から配置の設定カテゴリへ、そのプラグインの物がある区画だけに絞って移る。
// 絞っているプラグインは設定画面の中で持ち（SettingsScreen が渡す）、閉じれば消える。区画は配置の画面と Plugins の行が同じ導き方で引く
import { createContext, useContext } from "react"
import { type ArrangeSection, arrangementOf } from "../../../ui/arrangement"
import { useArrangement, useUiCatalog } from "../../../ui/store-context"

// 絞っているプラグインの id plugin（絞っていなければ null）と、プラグイン plugin で絞って配置の設定カテゴリへ移る show、絞るのをやめる clear
export interface ArrangementFocus {
  plugin: string | null
  show: (plugin: string) => void
  clear: () => void
}

const NO_FOCUS: ArrangementFocus = { plugin: null, show: () => {}, clear: () => {} }
const ArrangementFocusContext = createContext<ArrangementFocus>(NO_FOCUS)

export const ArrangementFocusProvider = ArrangementFocusContext.Provider

// 今の「配置で見る」（設定画面の外では絞らず、移らない）
export const useArrangementFocus = (): ArrangementFocus => useContext(ArrangementFocusContext)

// 配置の画面の区画（UI マッピングの差分を重ねた並びの行。ビジターの窓にだけ描く物は出さない）
export function useArrangeSections(): ArrangeSection[] {
  const ui = useUiCatalog()
  const { placed, changes, guarded, places } = useArrangement()
  return arrangementOf(placed, changes, ui.arrangeable, ui.widgets, guarded, places)
}
