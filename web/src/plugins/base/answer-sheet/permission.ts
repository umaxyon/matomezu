// アンサーシートの認可ステップ: 答えている間のクエスチョンを、ブックから無くさせず、AI にも中を変えさせない（answering-binder）。
// 答えの形を書いたタイプのページ（クエスチョン）は、AI でない者が名前を変えられず、1 枚だけ消すこともできない（question-by-ai）。
// 作る・中身を変えるのを止めるのは、AI 書きのタイプの認可ステップ（pages/ai-written.ts。答えの形を書いたタイプは AI 書きのタイプ）
import { isAI, workroomOfActor } from "../../../core/actor"
import { bindersOf, findBinder, findPage, NO_BINDER, NO_PAGE } from "../../../core/book"
import type { CatalogCheckDef, CoreCatalog } from "../../../core/core-catalog"
import type { PageChange, PermissionCheck, PermissionInput, PermissionQuery } from "../../../core/def/permission"
import { problem } from "../../../core/errors"
import { splitId } from "../../../core/names"
import { parsedRecord } from "../../../core/record-source"
import { NO_RECORD, REMOVED } from "../../../core/records"
import type { BinderEntry } from "../../../core/schema/book"
import { kit } from "../kit"
import { ENTRY_REMOVE } from "../library/entry-remove"
import type { Mail } from "../mail/mail"
import { MAIL } from "../mail/subject"
import { MARK_REMOVE } from "../mark"
import { PAGE_REMOVE } from "../pages/page-remove"
import { BASE_ID, isBuiltinId } from "../utils/plugin-id"
import { QUESTION_MAIL, questionMailOf } from "./question-mail"
import { ANSWER_SHEET, consultStage, NO_CONSULT } from "./sheet"

declare module "../../../core/catalog" {
  interface ActionExtras {
    asksDeliveryReview?: true // 納品の確認（delivery）を付けたアンサーシートを開けるアクション（ビルトインプラグインだけが書ける）
  }
}

// asksDeliveryReview は、ビルトインプラグインのアクションだけが書く
export const ASKS_DELIVERY_REVIEW_CHECK: CatalogCheckDef = catalog =>
  [...catalog.actions.values()]
    .filter(a => a.asksDeliveryReview && !isBuiltinId(a.id))
    .map(a => problem("E470", { id: a.id }))

// バインダ binder のページの id の並び
const pageIds = (binder: BinderEntry): string => binder.lineup.map(p => p.id).join("\n")

// 相談されている間に、問うた AI が直してよいページの変わり p か（ページのタイプのフィールド fields だけ。名前・紙・設定とアイテム（図）は変えない）
const onlyFieldsChanged = (p: PageChange, fields: readonly string[]): boolean =>
  p.change === "changed" && p.items.length === 0 && p.fields.every(f => fields.includes(f))

// 確かめ c が、利用者が答えているシートのクエスチョンを、そのブックから無くして（ゴミ箱に入れる・消す・ほかへ動かす）いないか。
// AI なら、そのページ（並びと中身）も変えていないか。ただし利用者が相談している（読む前・読んだ後・コンソールで話している間。consultStage）シートなら、問うたワークルームの AI は、並びを変えずにページの中身を直せる。
// 答えているのは、行った後もそのシートが答えている物（同じ書き込みでシートを閉じたクエスチョンは、無くしてよい）
function keepsAnswering(c: PermissionCheck, input: PermissionInput): boolean {
  if (c.kind !== "folder" || !c.before) return true
  const after = c.after && c.changes.place !== "trashed" ? c.after : undefined
  const changed = new Map(c.changes.pages.map(p => [p.id, p]))
  return bindersOf(c.before).every(before => {
    const open = input.readAfter.find(ANSWER_SHEET.id, [
      { key: "binder", eq: before.id },
      { key: "state", eq: "answering" },
    ])
    if (open.length === 0) return true
    const found = after ? findBinder(after, before.id) : NO_BINDER
    if (found === NO_BINDER) return false
    if (!isAI(c.actor)) return true
    if (pageIds(before) !== pageIds(found)) return false
    const sheet = ANSWER_SHEET.record.safeParse(open[0]).data
    const asked =
      sheet !== undefined && consultStage(sheet) !== NO_CONSULT && sheet.workroom === workroomOfActor(c.actor)
    const fields = Object.keys((sheet && input.catalog.pageTypes.get(sheet.pageType)?.fields) ?? {})
    return before.lineup.every(p => {
      const change = changed.get(p.id)
      return change === undefined || (asked && onlyFieldsChanged(change, fields))
    })
  })
}

export const ANSWERING_BINDER = kit.definePermission({
  id: "answering-binder",
  title: "A question being answered stays as it is",
  aiDescription:
    "the binder is a question with an answer sheet the user has not submitted or cancelled: it cannot leave its book, and you cannot change its pages, except that while the user asks you about it (a note or a mark to you on its pages, until you answer it with answer-sheet-consult-answer, or while you go on talking in the console), you can change the contents of its pages (not their names or figures, and no page added, removed or moved). Otherwise withdraw the sheet first with answer-sheet-withdraw (only until the user starts answering), or wait for the answers",
  readsSubjects: () => [ANSWER_SHEET.id],
  denies: () => false,
  // フォローステップが応じた変わり（チケットやワークルームが消えてワーカーブックを消す）も、答えているクエスチョンを無くすならきっかけのアクションごと止める
  followed: true,
  keeps: keepsAnswering,
})

// タイプ type が答えの形を書いているか
const takesAnswers = (catalog: CoreCatalog, type: string | undefined): boolean =>
  type !== undefined && catalog.pageTypes.get(type)?.answer !== undefined

// ページを 1 枚消すアクション（バインダの中のページも名指せる物）
const REMOVES_ONE: ReadonlySet<string> = new Set([PAGE_REMOVE.id, ENTRY_REMOVE.id])

// 行う前: AI でない者が、答えの形を書いたタイプのページの名前を変える・1 枚だけ消すか（置き場所を変える・ロックを掛け外しする・隠しページにする・戻す・バインダごと消すなら止めない）。
// ページが対象のアクション（page-update）は、名前と中身を 1 つで変えるので、行う前にはまとめて止める

function deniesUserQuestion(q: PermissionQuery, input: PermissionInput): boolean {
  if (q.kind === "record" || isAI(q.actor)) return false
  if (q.kind === "place") return false
  // アノテーション（伝言・マーク）は、クエスチョンのページにも付けられる
  if (q.kind === "page")
    return (
      q.action.target !== "annotations" &&
      takesAnswers(input.catalog, q.page.type) &&
      q.where?.entry !== "place" &&
      q.where?.entry !== "lock" &&
      q.where?.entry !== "hide"
    )
  const where = q.where
  if (!where) return false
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

// 行った後: AI でない者が、答えの形を書いたタイプのページの名前を変えて（ほかの所から動かしてきた物も）いないか、そのページをバインダから 1 枚だけ消していないか、
// そのタイプのバインダの名前を変えていないか
function keepsUserQuestion(c: PermissionCheck, input: PermissionInput): boolean {
  if (c.kind === "record" || c.kind === "place" || isAI(c.actor)) return true
  const rewritten = (p: { change: string; fields: readonly string[]; items: readonly string[] }) =>
    (p.change === "changed" || p.change === "movedIn") && p.fields.includes("title")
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
  title: "Only an AI names a question",
  aiDescription:
    "pages whose page type takes answers (question pages) keep the names an AI gave them: the user cannot change their names or remove one of them by itself (only the whole question), only move them",
  denies: deniesUserQuestion,
  keeps: keepsUserQuestion,
})

// 行う前: 問うたワークルームの AI が、答えを待つ相談（読んでいない・読んだ）があるクエスチョンのページの、マークを消すか。
// アノテーションのアクションはページで問うので、どのマークかでなく、そのページに答えを待つ相談があるかで止める（答えた後は消せる）
function deniesUnansweredMark(q: PermissionQuery, input: PermissionInput): boolean {
  if (q.kind !== "page" || q.action.id !== MARK_REMOVE.id || !isAI(q.actor)) return false
  const binder = q.folders[0]
  if (binder?.folderRole !== "binder") return false
  const page = q.page.id
  const workroom = workroomOfActor(q.actor)
  return input.read
    .find(ANSWER_SHEET.id, [
      { key: "binder", eq: binder.id },
      { key: "state", eq: "answering" },
    ])
    .some(r => {
      const sheet = ANSWER_SHEET.record.safeParse(r).data
      return (
        sheet?.workroom === workroom &&
        (sheet.consults ?? []).some(c => c.page === page && (c.state === "asking" || c.state === "seen"))
      )
    })
}

export const CONSULT_MARK = kit.definePermission({
  id: "consult-mark",
  title: "Answer a question's marks before removing them",
  aiDescription:
    "the user asked you about the question on this page with a note or a mark you have not answered: answer it with answer-sheet-consult-answer first, then you can remove the mark",
  readsSubjects: () => [ANSWER_SHEET.id],
  denies: deniesUnansweredMark,
})

// 確かめ: base 以外のプラグインのアクションが書けるアンサーシートとクエスチョン郵便は、入口の関数 answerSheetOpened で開いた物だけ（index.ts）。
// シートは、行った AI のワークルームの、答えのまだ無い新しいシートを足すだけ（変えない・消さない。同じバインダに答えている途中のシートが 2 つにならない）。
// クエスチョン郵便は、同じ書き込みで足したそのシートを指す物を足すだけ（送り手・番号・届く順は、郵便の種類の持ち主の確かめ mail-kind-owner と同じに確かめる）
function keepsOpenedSheet(c: PermissionCheck, input: PermissionInput): boolean {
  if (c.kind !== "record" || splitId(c.action.id).owner === BASE_ID) return true
  if (c.subject === ANSWER_SHEET.id) {
    if (c.before !== NO_RECORD || c.after === REMOVED || !isAI(c.actor)) return false
    const sheet = ANSWER_SHEET.record.safeParse(c.after).data
    if (!sheet || (sheet.delivery && !c.action.asksDeliveryReview)) return false
    const answering = input.readAfter.find(ANSWER_SHEET.id, [
      { key: "binder", eq: sheet.binder },
      { key: "state", eq: "answering" },
    ])
    return (
      sheet.workroom === workroomOfActor(c.actor) &&
      sheet.state === "answering" &&
      Object.keys(sheet.answers).length === 0 &&
      sheet.consults === undefined &&
      sheet.settledAt === undefined &&
      answering.length === 1
    )
  }
  if (c.subject !== MAIL.id || c.before !== NO_RECORD || c.after === REMOVED) return true
  const mail = c.after as Mail
  if (mail.mail !== QUESTION_MAIL.id) return true
  const sheetId = questionMailOf(mail.props)?.sheet
  if (sheetId === undefined || parsedRecord(ANSWER_SHEET, input.read.record(ANSWER_SHEET.id, sheetId)) !== NO_RECORD)
    return false
  const sheet = parsedRecord(ANSWER_SHEET, input.readAfter.record(ANSWER_SHEET.id, sheetId))
  return (
    sheet !== NO_RECORD &&
    sheet.workroom === workroomOfActor(c.actor) &&
    mail.to !== undefined &&
    "book" in mail.to &&
    mail.to.book === sheet.book
  )
}

export const SHEET_OPENED_BY_ASKER = kit.definePermission({
  id: "sheet-opened-by-asker",
  title: "A plugin opens only the answer sheets of its AI",
  aiDescription:
    "an action of a plugin other than base only opens a new answer sheet for the workroom of the AI that does it, with no answers yet, on a question that has no other sheet being answered, and adds only the question mail of a sheet it opens in the same write; it changes and removes no answer sheet",
  readsSubjects: () => [ANSWER_SHEET.id],
  denies: () => false,
  keeps: keepsOpenedSheet,
})
