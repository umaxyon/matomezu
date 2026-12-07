// ページのタイプの、隠しページにできるかの宣言（PageTypeDef の hideable）を効かせる所
import type { CoreCatalog } from "../core-catalog"
import { isHiddenPage, type PageMeta } from "../folders"

const UNHIDEABLE = "a page can be hidden only when its page type says it can (hideable)"

// 行った後: 隠しページかが変わったページ changed（行った後のページメタ。隠しページとして足した物も）のうち、隠しページになった物のタイプが、
// どれも hideable を名乗っているか。名乗っていない物があれば断りの文（AI への説明）
export const brokenHiding = (catalog: CoreCatalog, changed: readonly PageMeta[]): string | undefined =>
  changed.some(p => isHiddenPage(p) && catalog.pageTypes.get(p.type)?.hideable !== true) ? UNHIDEABLE : undefined
