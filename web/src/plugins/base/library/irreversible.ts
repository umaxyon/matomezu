// 消す物がクエスチョン（答えの形を書いたタイプのバインダ。base はそのタイプを戻せないタイプにする）を持つか: 消す前の確かめに、戻せないと添える行を出すのに使う
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Library } from "../../../core/folders"
import { QUESTION_TYPES } from "../answer-sheet"

// 書庫の表で、物 id（バインダ・ブック・フォルダ）か、その中の物に、クエスチョンが在るか（クエスチョンのページは 1 枚ずつ消せないので、ページ 1 枚は持たないとする）
export function holdsQuestion(catalog: Pick<CoreCatalog, "pageTypes">, library: Library, id: string): boolean {
  const question = (type: string) => {
    const def = catalog.pageTypes.get(type)
    return def !== undefined && QUESTION_TYPES(def)
  }
  const seen = new Set<string>()
  const holds = (at: string): boolean => {
    if (seen.has(at)) return false
    seen.add(at)
    const folder = library.folders[at]
    if (!folder) return false
    if (folder.folderRole === "binder" && question(folder.pageType)) return true
    return folder.lineup.some(r => r.kind !== "reference" && holds(r.id))
  }
  return holds(id)
}
