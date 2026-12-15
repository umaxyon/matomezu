// ページを描く所に付ける CSS 変数: 描いているページ（ui/scope.tsx の描いている場所）のテーマの値と文字の色の値（どちらもダイアログの下書きを重ねる）と、
// ページのタイプのプラグインのテーマキー（--<名前>）と、今の言語のページの字の字体の並び（--page-font）。テーマはページごとなので、ページを描く所ごとに置く:
// ステージは開いているページ、ステージの外で見るだけに描くページ（印刷区画・サムネイル・スクラップ）は、そのページ（PageLook で包む）

import { type CSSProperties, type ReactNode, useMemo } from "react"
import { NO_PAGE } from "../../../core/stage"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { tokenScopeOf } from "../../../ui/theme-vars"
import { useShownPage } from "../../../ui/view-hooks"
import { markerColorOf, markerVars, textColorVars } from "../text"
import { pageFontFamily } from "../text/page-font"
import { useTextColors } from "../text/use-text-colors"
import { usePageThemeVars } from "./use-page-theme-vars"

// 検索の当たりの色（当たりと今の当たり）: ページのテーマの強調の色を薄くした物。当たりを光らせる CSS はこれを読み、定義し直さない
const SEARCH_LOOK = {
  "--search-hit": "color-mix(in srgb, var(--theme-accent) 32%, transparent)",
  "--search-current": "color-mix(in srgb, var(--theme-accent) 70%, transparent)",
}

// 描いているページの見た目の CSS 変数（ページを描いていなければ空）
export function usePageLookStyle(): CSSProperties {
  const theme = usePageThemeVars()
  const colors = useTextColors()
  const page = useShownPage()
  const type = page === NO_PAGE ? undefined : page.type
  const catalog = useCatalog().core
  const lang = useMatomezuState(s => s.lang)
  return useMemo(
    () =>
      ({
        "--page-font": pageFontFamily(lang),
        ...(colors ? { ...theme, ...textColorVars(colors), ...SEARCH_LOOK } : {}),
        ...(type === undefined
          ? {}
          : { ...markerVars(markerColorOf(catalog, { type })), ...tokenScopeOf(catalog, type) }),
      }) as CSSProperties,
    [theme, colors, catalog, type, lang],
  )
}

// 描いているページの見た目の CSS 変数を、中の物に渡す（箱を作らない要素で包む。描いている場所を置いた中で使う）
export function PageLook({ children }: { children: ReactNode }) {
  const style = usePageLookStyle()
  return <div style={{ display: "contents", ...style }}>{children}</div>
}
