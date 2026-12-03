// パーツポジションの画面の区画を引くフック（パーツポジションの設定カテゴリと、Plugins の行の［パーツポジションで見る］が同じ導き方で引く）
import { type ArrangeSection, arrangementOf } from "../../../ui/arrangement"
import { useArrangement, useUiCatalog } from "../../../ui/store-context"

// パーツポジションの画面の区画（UI マッピングの差分を重ねた並びの行。ビジターの窓にだけ描く物は出さない）
export function useArrangeSections(): ArrangeSection[] {
  const ui = useUiCatalog()
  const { placed, changes, guarded, places } = useArrangement()
  return arrangementOf(placed, changes, ui.arrangeable, ui.widgets, guarded, places)
}
