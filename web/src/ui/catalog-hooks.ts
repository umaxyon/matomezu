// 機能台帳と見た目の表を引くフック（読むだけ）
import type { CoreCatalog } from "../core/core-catalog"
import type { UiCatalog } from "./plugin"
import { useCatalog, useUiCatalog as useUi } from "./store-context"

// 機能台帳（定義の表。読むだけ。コマンドの ctx.catalog と同じ物）
export function useCoreCatalog(): CoreCatalog {
  return useCatalog().core
}

// 見た目の表（ほかのプラグインのアイテムを描くプレゼンテーションが使う。読むだけ）
export function useUiCatalog(): UiCatalog {
  return useUi()
}
