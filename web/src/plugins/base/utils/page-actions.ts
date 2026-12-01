// ページのタイプで使えるアクションの一覧（AI や一覧に並べるための読み方。決まりは土台の inspect の、タイプだけで問う問いと同じ）
import type { CoreCatalog } from "../../../core/core-catalog"
import { inspect } from "../../../core/inspect"
import type { Page } from "../../../core/schema/book"

// タイプ type のページで使えるアクション（表の並び）: タイプが選んだ物に付くアクションとタイプが足すアクションから、タイプが外すアクションを除く。
// ブック自身だけを変えるアクション（許可スコープが "book"）は、タイプでは決まらないので、タイプに依らない付く先（attach の books）だけで並べる
export function actionsOfPage(catalog: CoreCatalog, page: Pick<Page, "type">): readonly string[] {
  return [...catalog.actions.keys()].filter(
    action => inspect(catalog, { kind: "type", action, type: page.type }).value === true,
  )
}
