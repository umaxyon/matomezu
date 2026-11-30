// 戻せないタイプ（core/core-catalog.ts の irreversibleTypes。base ではクエスチョンのタイプ）の物を、消す物が持つか: 消す前の確かめに、戻せないと添える行を出すのに使う
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Library } from "../../../core/folders"

// 書庫の表で、物 id（ページ・バインダ・ブック・フォルダ）か、その中の物に、戻せないタイプのページかバインダが在るか
export function holdsIrreversible(
  catalog: Pick<CoreCatalog, "irreversibleTypes">,
  library: Library,
  id: string,
): boolean {
  const types = catalog.irreversibleTypes
  if (types.size === 0) return false
  const seen = new Set<string>()
  const holds = (at: string): boolean => {
    if (seen.has(at)) return false
    seen.add(at)
    const page = library.pages[at]
    if (page) return types.has(page.type)
    const folder = library.folders[at]
    if (!folder) return false
    if (folder.folderRole === "binder" && types.has(folder.pageType)) return true
    return folder.lineup.some(r => r.kind !== "reference" && holds(r.id))
  }
  return holds(id)
}
