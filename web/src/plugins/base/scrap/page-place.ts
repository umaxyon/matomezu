// ページの名前と、それを入れている物の名前（スクラップトレイのサムネイルと、使っている所の一覧で、ページを「ブック › ページ」と呼ぶため）
import { type Naming, titleOf } from "../../../core/entry-titles"
import type { Library } from "../../../core/folders"
import type { Outermost } from "../../../core/folders-tree"
import { openablePageRow } from "../utils/page-row"

// 開けるページ page の名前 title と、それを入れているブックかブックの外のバインダ within（ブックの外のページ 1 枚なら無し）。開けなければ undefined。
// フォルダの表とページメタで答える（ページの中身を持っていなくても）
export function pagePlaceOf(
  from: Library,
  page: string,
  naming: Naming,
): { title: string; within?: { entry: Outermost; title: string } } | undefined {
  const at = openablePageRow(from, page)
  if (!at) return undefined
  const { outermost, row } = at
  const role = from.folders[outermost.id]?.folderRole
  const within = role === "book" || role === "binder" ? titleOf(from, "folder", outermost.id, naming) : undefined
  return within === undefined ? { title: row.title } : { title: row.title, within: { entry: outermost, title: within } }
}

// ページ page を「ブック名 › ページ名」と呼ぶ名前（ブックの外のページ 1 枚ならページ名だけ。開けなければ undefined）
export function pageLabelOf(from: Library, page: string, naming: Naming): string | undefined {
  const at = pagePlaceOf(from, page, naming)
  if (!at) return undefined
  return at.within === undefined ? at.title : `${at.within.title} › ${at.title}`
}
