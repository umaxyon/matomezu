// ページに付いたアノテーションのうち、効く物

import { type Annotation, anchorIds, fits } from "../../../core/annotation"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ItemPage } from "../../../core/placed"

// ページ page の、効くアノテーション: 決まりを守る物だけ（種類が無い物 W018・形が合わない物 W019 は残っても効かないので除く）。除く物が無ければ同じ並び
export function usableAnnotations(
  catalog: CoreCatalog,
  page: ItemPage,
  annotations: readonly Annotation[],
): readonly Annotation[] {
  const ids = anchorIds(page)
  const usable = annotations.filter(a => fits(catalog, page, ids, a))
  return usable.length === annotations.length ? annotations : usable
}
