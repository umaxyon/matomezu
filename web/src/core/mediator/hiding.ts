// ページのタイプの、隠しページにできるかの宣言（PageTypeDef の hideable）を効かせる所
import type { CoreCatalog } from "../core-catalog"
import { BORN_HIDDEN } from "../def/page-type"
import { isHiddenPage, type PageMeta, type PageRow, type TableChanges } from "../folders"
import { REMOVED } from "../records"

const UNHIDEABLE = "a page can be hidden only when its page type says it can (hideable)"

// 行った後: 隠しページかが変わったページ changed（行った後のページメタ。隠しページとして足した物も）のうち、隠しページになった物のタイプが、
// どれも hideable を名乗っているか。名乗っていない物があれば断りの文（AI への説明）
export const brokenHiding = (catalog: CoreCatalog, changed: readonly PageMeta[]): string | undefined =>
  changed.some(p => isHiddenPage(p) && catalog.pageTypes.get(p.type)?.hideable === undefined) ? UNHIDEABLE : undefined

// 書庫の変わり changes のうち、新しく出来たページ（行う前のページの表 was に id が無かった物）で、タイプが隠しページで生まれる（hideable が BORN_HIDDEN）物を、
// 隠しページにした変わり（当たる物が無ければ changes のまま）。プラグインの書いた hidden の確かめの後に、土台がかける（画面の履歴の置き直しにはかけない）
export function bornHiddenIn(
  catalog: CoreCatalog,
  was: Readonly<Record<string, unknown>>,
  changes: TableChanges,
): TableChanges {
  const born = Object.entries(changes.pages).flatMap(([id, row]) =>
    row !== REMOVED && !(id in was) && !isHiddenPage(row) && catalog.pageTypes.get(row.type)?.hideable === BORN_HIDDEN
      ? [[id, { ...row, hidden: true } as PageRow] as const]
      : [],
  )
  return born.length === 0 ? changes : { ...changes, pages: { ...changes.pages, ...Object.fromEntries(born) } }
}
