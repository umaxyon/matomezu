// アンサーシートの認可ステップ: 答えている間のクエスチョンを、ブックから無くさせず、AI にも中を変えさせない（answering-binder）。
// 答えの形を書いたタイプのページ（クエスチョン）は AI だけが書く。利用者は作れず、名前・中身も変えられず、1 枚だけ消すこともできない（question-by-ai）
import { isAI } from "../../../core/actor"
import { bindersOf, findBinder, findPage, NO_BINDER, NO_PAGE } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { PermissionCheck, PermissionInput, PermissionQuery } from "../../../core/def/permission"
import type { BinderEntry } from "../../../core/schema/book"
import { kit } from "../kit"
import { ENTRY_REMOVE } from "../library/entry-remove"
import { PAGE_REMOVE } from "../pages/page-remove"
import { ANSWER_SHEET } from "./sheet"

// バインダ binder のページの id の並び
const pageIds = (binder: BinderEntry): string => binder.lineup.map(p => p.id).join("\n")

// 確かめ c が、利用者が答えているシートのクエスチョンを、そのブックから無くして（ゴミ箱に入れる・消す・ほかへ動かす）いないか。
// AI なら、そのページ（並びと中身）も変えていないか
function keepsAnswering(c: PermissionCheck, input: PermissionInput): boolean {
  if (c.kind !== "folder" || !c.before) return true
  const after = c.after && c.changes.place !== "trashed" ? c.after : undefined
  const changed = new Set(c.changes.pages.map(p => p.id))
  return bindersOf(c.before).every(before => {
    const open = input.read.find(ANSWER_SHEET.id, [
      { key: "binder", eq: before.id },
      { key: "state", eq: "answering" },
    ])
    if (open.length === 0) return true
    const found = after ? findBinder(after, before.id) : NO_BINDER
    if (found === NO_BINDER) return false
    if (!isAI(c.actor)) return true
    return pageIds(before) === pageIds(found) && !before.lineup.some(p => changed.has(p.id))
  })
}

export const ANSWERING_BINDER = kit.definePermission({
  id: "answering-binder",
  title: "A question being answered stays as it is",
  aiDescription:
    "the binder is a question with an answer sheet the user has not submitted or cancelled: it cannot leave its book, and you cannot change its pages. Withdraw the sheet first with answer-sheet-withdraw (only until the user starts answering), or wait for the answers",
  readsSubjects: () => [ANSWER_SHEET.id],
  denies: () => false,
  // フォローステップが応じた変わり（チケットやワークルームが消えてワーカーブックを消す）も、答えているクエスチョンを無くすならきっかけのアクションごと止める
  followed: true,
  keeps: keepsAnswering,
})

// タイプ type が答えの形を書いているか（そのタイプのページは AI だけが書く）
const takesAnswers = (catalog: CoreCatalog, type: string | undefined): boolean =>
  type !== undefined && catalog.pageTypes.get(type)?.answer !== undefined

// ページを 1 枚消すアクション（バインダの中のページも名指せる物）
const REMOVES_ONE: ReadonlySet<string> = new Set([PAGE_REMOVE.id, ENTRY_REMOVE.id])

// 行う前: 利用者が、答えの形を書いたタイプのページを作る・中身を変える・名前を変える・1 枚だけ消すか（置き場所を変える・バインダごと消すなら止めない）

function deniesUserQuestion(q: PermissionQuery, input: PermissionInput): boolean {
  if (q.kind === "record" || isAI(q.actor)) return false
  if (q.kind === "place")
    return q.entry.kind === "page" && "made" in q.entry && takesAnswers(input.catalog, q.entry.pageType)
  // アノテーション（伝言・マーク）は、クエスチョンのページにも付けられる
  if (q.kind === "page")
    return q.action.target !== "annotations" && takesAnswers(input.catalog, q.page.type) && q.where?.entry !== "place"
  const where = q.where
  if (!where) return false
  if (where.creates !== undefined && takesAnswers(input.catalog, where.creates)) return true
  // クエスチョンのページを 1 枚だけ消す（ブックの page-remove と、書庫の entry-remove）は止める。バインダごとなら消せる
  if (REMOVES_ONE.has(q.action.id)) {
    const named = [...(where.page !== undefined ? [where.page] : []), ...(where.entries ?? [])]
    if (
      named.some(id => {
        const page = findPage(q.folder, id)
        return page !== NO_PAGE && takesAnswers(input.catalog, page.page.type)
      })
    )
      return true
  }
  // ほかのエントリの変え方は、名前を変えるときだけ止める（動かす・バインダごと消すはよい。写すのは、タイプがページの複製を書かないので止まる）
  if (where.entriesChange !== "title" || !where.entries) return false
  return where.entries.some(id => {
    const page = findPage(q.folder, id)
    if (page !== NO_PAGE) return takesAnswers(input.catalog, page.page.type)
    const binder = findBinder(q.folder, id)
    return binder !== NO_BINDER && takesAnswers(input.catalog, binder.pageType)
  })
}

// 行った後: 利用者が、答えの形を書いたタイプのページの名前・中身を変えて（ほかの所から動かしてきた物も）いないか、そのページをバインダから 1 枚だけ消していないか、
// そのタイプのバインダの名前を変えていないか
function keepsUserQuestion(c: PermissionCheck, input: PermissionInput): boolean {
  if (c.kind === "record" || c.kind === "place" || isAI(c.actor)) return true
  const rewritten = (p: { change: string; fields: readonly string[]; items: readonly string[] }) =>
    (p.change === "changed" || p.change === "movedIn") && (p.fields.length > 0 || p.items.length > 0)
  if (c.kind === "page") return !(c.after && takesAnswers(input.catalog, c.after.type) && rewritten(c.change))
  const after = c.after
  if (!after) return true
  const pagesKept = c.changes.pages.every(p => {
    if (!rewritten(p)) return true
    const found = findPage(after, p.id)
    return found === NO_PAGE || !takesAnswers(input.catalog, found.page.type)
  })
  const before = c.before
  // クエスチョンのページは 1 枚ずつ消さない（バインダごと消す）
  const wholeKept =
    !before ||
    c.changes.pages.every(p => {
      if (p.change !== "removed") return true
      const was = findPage(before, p.id)
      if (was === NO_PAGE || was.binder === NO_BINDER || !takesAnswers(input.catalog, was.page.type)) return true
      return findBinder(after, was.binder.id) === NO_BINDER
    })
  const namesKept =
    !before ||
    bindersOf(after).every(b => {
      if (!takesAnswers(input.catalog, b.pageType)) return true
      const was = findBinder(before, b.id)
      return was === NO_BINDER || was.title === b.title
    })
  return pagesKept && wholeKept && namesKept
}

export const QUESTION_BY_AI = kit.definePermission({
  id: "question-by-ai",
  title: "Only an AI writes a question",
  aiDescription:
    "pages whose page type takes answers (question pages) are written only by an AI: the user cannot make them, change their names and contents, or remove one of them by itself (only the whole question), only move them",
  denies: deniesUserQuestion,
  keeps: keepsUserQuestion,
})
