// AI 書きのタイプ: タイプの定義に aiWritten を書いたタイプと、答えの形（answer）を書いたタイプ（クエスチョン）。
// そのタイプのページは AI だけが作り、中身（タイプの fields とアイテム）を変える。止めるのは AI でないアクター（利用者・ビジター・ペアリングしたホスト）。
// 名前・紙・設定を変える・動かす・消す・写すは止めない（クエスチョンの名前と 1 枚ずつ消すのは、answer-sheet の question-by-ai が止める）
import { isAI } from "../../../core/actor"
import { findPage, NO_PAGE } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { PermissionCheck, PermissionInput, PermissionQuery } from "../../../core/def/permission"
import { kit } from "../kit"

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // AI だけが作り、中身を変えるタイプか（答えの形を書いたタイプは、書かなくても AI 書きのタイプ）
    aiWritten?: true
  }
}

// タイプ type が AI 書きのタイプか
export function isAiWritten(catalog: Pick<CoreCatalog, "pageTypes">, type: string | undefined): boolean {
  const def = type === undefined ? undefined : catalog.pageTypes.get(type)
  return def !== undefined && (def.aiWritten === true || def.answer !== undefined)
}

// 変わったページのフィールド fields とアイテム items のうちに、タイプ type の中身（タイプの fields とアイテム）があるか
function contentChanged(
  catalog: CoreCatalog,
  type: string,
  fields: readonly string[],
  items: readonly string[],
): boolean {
  const own = catalog.pageTypes.get(type)?.fields ?? {}
  return items.length > 0 || fields.some(f => f in own)
}

// 行う前: AI でない者が、AI 書きのタイプのページを作るか（窓の中だけの書き込みの間だけ行えるアクションは、データに残らないので作れる）
function deniesNonAI(q: PermissionQuery, input: PermissionInput): boolean {
  if (q.kind === "record" || isAI(q.actor) || q.action.windowOnly) return false
  if (q.kind === "place")
    return q.entry.kind === "page" && "made" in q.entry && isAiWritten(input.catalog, q.entry.pageType)
  if (q.kind === "page") return false
  return q.where?.creates !== undefined && isAiWritten(input.catalog, q.where.creates)
}

// 行った後: AI でない者が、AI 書きのタイプのページの中身を変えて（ほかの所から動かしてきた物も）いないか
function keepsNonAI(c: PermissionCheck, input: PermissionInput): boolean {
  if (c.kind === "record" || c.kind === "place" || isAI(c.actor)) return true
  const rewritten = (type: string, p: { change: string; fields: readonly string[]; items: readonly string[] }) =>
    (p.change === "changed" || p.change === "movedIn") && contentChanged(input.catalog, type, p.fields, p.items)
  if (c.kind === "page")
    return !(c.after && isAiWritten(input.catalog, c.after.type) && rewritten(c.after.type, c.change))
  const after = c.after
  if (!after) return true
  return c.changes.pages.every(p => {
    const found = findPage(after, p.id)
    return found === NO_PAGE || !isAiWritten(input.catalog, found.page.type) || !rewritten(found.page.type, p)
  })
}

export const AI_WRITTEN = kit.definePermission({
  id: "ai-written",
  title: "Only an AI writes the page",
  aiDescription:
    "pages of a page type that only an AI writes (such as HTML pages and question pages) are made and filled only by an AI: the user cannot make them or change their contents",
  denies: deniesNonAI,
  keeps: keepsNonAI,
})
