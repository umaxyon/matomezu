// 消す物が戻せないタイプ（機能台帳の irreversibleTypes。base はクエスチョンのタイプをそうする）のバインダを持つか: 消す前の確かめに、戻せないと添える行を出すのに使う
import type { Library } from "../../../core/folders"
import { type IrreversibleTable, isIrreversible } from "../../../core/mediator"

// 書庫の表で、物 id（バインダ・ブック・フォルダ）か、その中の物に、戻せないタイプのバインダが在るか（戻せないタイプのページは 1 枚ずつ消せないので、ページ 1 枚は持たないとする）
export function holdsIrreversible(catalog: IrreversibleTable, library: Library, id: string): boolean {
  const seen = new Set<string>()
  const holds = (at: string): boolean => {
    if (seen.has(at)) return false
    seen.add(at)
    const folder = library.folders[at]
    if (!folder) return false
    if (folder.folderRole === "binder" && isIrreversible(catalog, folder.pageType)) return true
    return folder.lineup.some(r => r.kind !== "reference" && holds(r.id))
  }
  return holds(id)
}
