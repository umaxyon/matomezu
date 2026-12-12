// ブックの中身の明暗: ブックの中身はページの明暗（紙の色で決まり、紙の色が明暗で違えば利用者の OS の明暗。base の book-look/tokens.ts の pageSchemeOf）で描く
// （ui/theme-vars.ts の light-dark()）ので、色の見本など、色を 1 つに決めて見せる所も同じ明暗の値を選ぶ
import { useMemo, useSyncExternalStore } from "react"
import { NO_PAGE } from "../../../core/stage"
import type { Shades } from "../../../core/theme"
import { useCatalog } from "../../../ui/store-context"
import { useShownPage } from "../../../ui/view-hooks"
import { pageTokens } from "./look"
import { pageSchemeOf } from "./tokens"

const DARK = "(prefers-color-scheme: dark)"

const subscribe = (changed: () => void) => {
  const query = typeof matchMedia === "undefined" ? null : matchMedia(DARK)
  query?.addEventListener("change", changed)
  return () => query?.removeEventListener("change", changed)
}
const isDark = () => typeof matchMedia !== "undefined" && matchMedia(DARK).matches

// 今の OS の明暗が暗いか
export const useDarkScheme = (): boolean => useSyncExternalStore(subscribe, isDark, () => false)

// 描いているページ（ダイアログの下書きを重ねたページ）が暗い側で描かれるか。ページを描いていなければ OS の明暗
export function usePageDark(): boolean {
  const os = useDarkScheme()
  const catalog = useCatalog().core
  const page = useShownPage()
  const scheme = useMemo(
    () => (page === NO_PAGE ? "light dark" : pageSchemeOf(pageTokens(catalog, page).paper)),
    [catalog, page],
  )
  return scheme === "light dark" ? os : scheme === "dark"
}

// 明暗のある値 shades の、明暗 dark の値
export const shadeOf = (shades: Shades, dark: boolean): string => (dark ? shades.dark : shades.light)
