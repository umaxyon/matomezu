// 画面のスキンの明暗: 設定のスキンがインスタンスに在ればその明暗、"auto" とインスタンスに無いスキンなら OS の明暗（SkinStyle が自動のスキンで描くのと同じ）
import { useSyncExternalStore } from "react"
import type { Scheme } from "../../core/def/skin"
import { skinOf } from "../../core/settings"
import { useInstance, useMatomezuState } from "../store-context"

const DARK = "(prefers-color-scheme: dark)"

const subscribe = (changed: () => void) => {
  const query = typeof matchMedia === "undefined" ? null : matchMedia(DARK)
  query?.addEventListener("change", changed)
  return () => query?.removeEventListener("change", changed)
}
const osScheme = (): Scheme => (typeof matchMedia !== "undefined" && matchMedia(DARK).matches ? "dark" : "light")

// 今の OS の明暗
export const useOsScheme = (): Scheme => useSyncExternalStore(subscribe, osScheme, () => "light" as const)

export function useSkinScheme(): Scheme {
  const catalog = useInstance().catalog.core
  const skin = useMatomezuState(s => skinOf(catalog, s.settings))
  const os = useOsScheme()
  return catalog.skins.get(skin)?.scheme ?? os
}
