// 定義が自分の物と同じに使うテーマキー: 宣言した物（定義の tokens・プラグインの tokens）と、ほかのプラグインから名指した物（borrowedTokens）。
// プラグインの見た目は、これを --<名前> の短い名前で読む（土台がそのプラグインの物を描く要素に置く）
import type { CoreCatalog } from "./core-catalog"
import { splitId } from "./names"

type Scoped = Pick<CoreCatalog, "pageTypes" | "items" | "tokens">

// プラグイン owner の物を描く要素に、短い名前で置くテーマキーの id: そのプラグインのアイテム・ページのタイプ・プラグインが宣言した物と、
// そのアイテム・タイプが名指した物
export function scopeTokenIds(catalog: Scoped, owner: string): string[] {
  const defs = [...catalog.pageTypes.values(), ...catalog.items.values()].filter(d => splitId(d.id).owner === owner)
  return [
    ...new Set([
      ...defs.flatMap(d => d.tokens.map(t => t.id)),
      ...[...catalog.tokens.keys()].filter(id => splitId(id).owner === owner),
      ...defs.flatMap(d => d.borrowedTokens ?? []),
    ]),
  ]
}
