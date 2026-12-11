// 描いているページで効いている文字の色（ページの上書きと、利用者の設定の上書き。利用者の上書きがいちばん強い）。
// ダイアログの下書きを重ねたページで決める。ページを描いていなければ null

import { useMemo } from "react"
import { NO_PAGE } from "../../../core/stage"
import { useCatalog } from "../../../ui/store-context"
import { useShownPage, useUserSetting } from "../../../ui/view-hooks"
import { markerColorOf } from "./marker"
import { type TextColorValues, textColorsOf, USER_TEXT_COLORS } from "./text-colors"

export function useTextColors(): ReadonlyMap<string, string> | null {
  const catalog = useCatalog().core
  const page = useShownPage()
  const viewer = useUserSetting(USER_TEXT_COLORS.id) as TextColorValues
  return useMemo(() => (page === NO_PAGE ? null : textColorsOf(catalog, page, viewer)), [catalog, page, viewer])
}

// 文字の色 id の、描いているページで効いている色（ページを描いていなければ文字の色の定義の色。知らない id なら字の色）。
// ダイアログの見本など、ページの CSS の変数が届かない所で塗るとき
export function useTextColorHex(): (id: string) => string {
  const catalog = useCatalog().core
  const colors = useTextColors()
  return id => colors?.get(id) ?? catalog.textColors.get(id)?.color ?? "currentColor"
}

// 描いているページのマーカーの色（ページのテーマで決める）。ページを描いていなければ null
export function useMarkerColor(): string | null {
  const catalog = useCatalog().core
  const page = useShownPage()
  return useMemo(() => (page === NO_PAGE ? null : markerColorOf(catalog, page)), [catalog, page])
}
