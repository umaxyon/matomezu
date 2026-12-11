// 描いているページのテーマの値（CSS 変数）と、ページの明暗（color-scheme。紙の色で決まる）。ダイアログの下書きを重ねたページで決める。ページを描いていなければ undefined

import { type CSSProperties, useMemo } from "react"
import { NO_PAGE } from "../../../core/stage"
import { pageSchemeOf } from "../../../core/theme"
import { useCatalog } from "../../../ui/store-context"
import { themeVars } from "../../../ui/theme-vars"
import { useShownPage } from "../../../ui/view-hooks"
import { pageTokens } from "./look"

export function usePageThemeVars(): CSSProperties | undefined {
  const catalog = useCatalog().core
  const page = useShownPage()
  return useMemo(() => {
    if (page === NO_PAGE) return undefined
    const tokens = pageTokens(catalog, page)
    return { colorScheme: pageSchemeOf(tokens.paper), ...themeVars(tokens) }
  }, [catalog, page])
}
