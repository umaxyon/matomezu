// 機能台帳ごとの覚え: 値を鍵にして、その機能台帳で計算した物を覚える（機能台帳を組み直すと、新しい台帳の覚えになる）
import type { CoreCatalog } from "./core-catalog"

export type CatalogKept<T> = WeakMap<CoreCatalog, WeakMap<object, T>>

// 覚え all の、機能台帳 catalog の分（無ければ作る）
export function keptFor<T>(all: CatalogKept<T>, catalog: CoreCatalog): WeakMap<object, T> {
  let kept = all.get(catalog)
  if (!kept) {
    kept = new WeakMap()
    all.set(catalog, kept)
  }
  return kept
}
