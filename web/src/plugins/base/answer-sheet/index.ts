// アンサーシート: クエスチョン（答えの形を書いたページのタイプのバインダ。AI が書く）に、利用者が答えを貯める入れ物。1 回問うごとに 1 件で、サブミットすると問うたワークルームへ答えが届く。
// 開く answer-sheet-open（AI）・答える answer-sheet-answer（利用者）・サブミットかキャンセル answer-sheet-settle（利用者）・
// 取り下げる answer-sheet-withdraw（問うた AI。利用者が答え始める前だけ）。答えている間のクエスチョンは、認可ステップ answering-binder が守る
import { z } from "zod"
import { isAI, NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import { bindersOf, findBinder, NO_BINDER, pagesIn } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ActionContext } from "../../../core/def/action"
import type { PermissionCheck, PermissionInput } from "../../../core/def/permission"
import type { ItemPage } from "../../../core/placed"
import type { BinderEntry, StageLineup } from "../../../core/schema/book"
import { kit } from "../kit"
import { WORKROOM } from "../participant"
import { readerIn } from "../participant/activity"
import { workroomIn } from "../participant/workroom"
import { keyRowsIn } from "../utils/key-rows"

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // 1 ページの答えの形（書いたページのタイプのバインダだけを、クエスチョンにしてアンサーシートを開ける）。schema は答えの値の形、
    // problem は、今のページに合わない答え（消えた選択肢など）か答えの無いことの理由（英語。合えば null）。答えるときとサブミットするときに確かめる。
    // aiAnswer は、サブミットで AI に送る答えの形（選んだ選択肢の id に文を添えるなど、ページを読み直さずに分かる形。無ければ答えのまま）。答えの無いページには呼ばない
    answer?: {
      schema: z.ZodType
      problem?(catalog: CoreCatalog, page: ItemPage, answer: unknown): string | null
      aiAnswer?(page: ItemPage, answer: unknown): unknown
    }
  }
}

// 答えている・サブミットした・キャンセルした・取り下げた
const STATES = ["answering", "submitted", "cancelled", "withdrawn"] as const

const AnswerSheetSchema = z.strictObject({
  id: z.string().min(1),
  book: z.string().min(1), // クエスチョンが入っているブック
  binder: z.string().min(1), // クエスチョン
  workroom: z.string().min(1), // 問うたワークルームの id（サブミットするときに、今の名前で送る）
  state: z.enum(STATES),
  answers: z.record(z.string(), z.unknown()), // ページの id → 答え
  openedAt: z.string(),
  settledAt: z.string().optional(),
})
export type AnswerSheet = z.output<typeof AnswerSheetSchema>

export const ANSWER_SHEET = kit.defineSubject({
  id: "answer-sheet",
  title: "Answer sheet",
  aiDescription:
    "The user's answers to a question (a binder of question pages), one for each time it is asked (open one with answer-sheet-open). You cannot read it: the answers come to you as a message when the user submits them.",
  record: AnswerSheetSchema,
  // 問うたワークルーム（サブミットするときに今の名前を引く）
  refers: s => [{ subject: WORKROOM.id, id: s.workroom }],
  keys: {
    binder: { type: "text", of: s => s.binder },
    state: { type: "text", of: s => s.state },
    workroom: { type: "text", of: s => s.workroom },
  },
})

// ページのタイプが答えの形を書いていれば、その形
const answerOf = (catalog: CoreCatalog, page: ItemPage) => catalog.pageTypes.get(page.type)?.answer

// 答え answer が、ページ page の今の問いに合わない理由（合えば null。答えの形を書いていないタイプのページなら、その旨）
export function answerProblem(catalog: CoreCatalog, page: ItemPage, answer: unknown): string | null {
  const def = answerOf(catalog, page)
  if (!def) return `page ${page.id} takes no answer`
  if (answer !== undefined && !def.schema.safeParse(answer).success)
    return `the answer to page ${page.id} is not in the shape its page type takes`
  return def.problem?.(catalog, page, answer) ?? null
}

// ブック book の中の、クエスチョン binder のページ（そのバインダが無いか、答えの形を書いたタイプのバインダでなければ理由）
function questionPages(catalog: CoreCatalog, book: StageLineup, binder: string): readonly ItemPage[] | string {
  const found = findBinder(book, binder)
  if (found === NO_BINDER) return `there is no binder ${binder} in book ${book.id}`
  if (!catalog.pageTypes.get(found.pageType)?.answer) return `the pages of binder ${binder} take no answers`
  return pagesIn(book, binder)
}

// 利用者が答えている途中のシート（閉じた物は変えない）
const answering = (now: AnswerSheet | "none"): AnswerSheet | undefined =>
  now !== "none" && now.state === "answering" ? now : undefined

// 問うたワークルームの今の名前（無ければ undefined）
const workroomName = (ctx: ActionContext, id: string): string | undefined => workroomIn(readerIn(ctx), id)?.name

const BOOK = z.string().min(1)

export const ANSWER_SHEET_OPEN = kit.defineAction({
  id: "answer-sheet-open",
  aiDescription:
    "Open an answer sheet on a question, a binder of question pages (a binder whose page type takes answers) in book, for your workroom: the user answers the questions there and submits them, and the answers come to you as a message then (you cannot read the sheet before). While the sheet is open, the question cannot leave its book and you cannot change its pages. To change the questions, withdraw the sheet first (answer-sheet-withdraw, only until the user starts answering): you can withdraw it, change the pages and open a new sheet in one call. Returns the sheet's id. Refused while the binder has a sheet the user has not submitted or cancelled, and when you are not in a workroom.",
  title: "Open an answer sheet",
  target: ANSWER_SHEET.id,
  // 同じバインダのシートの、索引キーだけ（答えている物があれば断る）
  reads: args => [{ subject: ANSWER_SHEET.id, where: [{ key: "binder", eq: args.binder }], keysOnly: true }],
  readsBooks: args => [args.book],
  args: z.strictObject({ book: BOOK, binder: z.string().min(1) }),
  run: (now, args, ctx) => {
    if (now !== "none") return null
    const room = workroomOfActor(ctx.actor)
    if (room === NO_WORKROOM) return null
    const book = ctx.books?.[args.book]
    if (!book) return { declined: `there is no book ${args.book}` }
    const pages = questionPages(ctx.catalog, book, args.binder)
    if (typeof pages === "string") return { declined: pages }
    const open = keyRowsIn(ctx, ANSWER_SHEET.id).find(
      s => s.keys.binder === args.binder && s.keys.state === "answering",
    )
    if (open)
      return {
        declined:
          open.keys.workroom === room
            ? `the binder has answer sheet ${open.id} you opened, which the user has not submitted or cancelled: withdraw it (answer-sheet-withdraw on that record) to ask again`
            : `the binder has answer sheet ${open.id} another workroom opened, which the user has not submitted or cancelled: wait until the user does`,
      }
    const id = ctx.newId()
    const next: AnswerSheet = {
      id,
      book: args.book,
      binder: args.binder,
      workroom: room,
      state: "answering",
      answers: {},
      openedAt: ctx.now,
    }
    return {
      next,
      result: { sheet: id },
      aiEditTickets: [{ book: args.book, key: id, outcome: "open" as const }],
    }
  },
})

// シート sheet の、ブック book の中のクエスチョンのページ（book がシートのブックでなければ null、ブックかバインダが無ければ理由）
function sheetPages(
  ctx: ActionContext,
  sheet: AnswerSheet,
  book: string,
): { book: StageLineup; pages: readonly ItemPage[] } | { declined: string } | null {
  if (book !== sheet.book) return null
  const lineup = ctx.books?.[book]
  if (!lineup) return { declined: `there is no book ${book}` }
  const pages = questionPages(ctx.catalog, lineup, sheet.binder)
  return typeof pages === "string" ? { declined: pages } : { book: lineup, pages }
}

export const ANSWER_SHEET_ANSWER = kit.defineAction({
  id: "answer-sheet-answer",
  aiDescription:
    "Done by the user's screen when the user answers a question page (page) of the answer sheet named by on.record (only the user). Without answer, the answer to that page is cleared.",
  title: "Answer a question",
  target: ANSWER_SHEET.id,
  userOnly: true,
  // クエスチョンが入っているブック（画面が渡す。シートのブックと違えば断る）
  readsBooks: args => [args.book],
  args: z.strictObject({ book: BOOK, page: z.string().min(1), answer: z.unknown().optional() }),
  run: (now, args, ctx) => {
    const sheet = answering(now)
    if (!sheet) return null
    const found = sheetPages(ctx, sheet, args.book)
    if (!found || "declined" in found) return found
    const page = found.pages.find(p => p.id === args.page)
    if (!page) return { declined: `page ${args.page} is not a question page of the sheet` }
    if (args.answer === undefined) {
      const { [args.page]: _gone, ...answers } = sheet.answers
      return { next: { ...sheet, answers }, result: {} }
    }
    const problem = answerProblem(ctx.catalog, page, args.answer)
    if (problem) return { declined: problem }
    return { next: { ...sheet, answers: { ...sheet.answers, [args.page]: args.answer } }, result: {} }
  },
})

// ページ page の答え answer を、AI に送る形にした物（タイプが aiAnswer を書いていなければ答えのまま）
const aiAnswerOf = (catalog: CoreCatalog, page: ItemPage, answer: unknown): unknown => {
  const def = answerOf(catalog, page)
  return def?.aiAnswer ? def.aiAnswer(page, answer) : answer
}

// 問うた AI へ送る、サブミットした答えの文（英語）
const submittedText = (catalog: CoreCatalog, sheet: AnswerSheet, pages: readonly ItemPage[]): string =>
  `The user submitted answer sheet ${sheet.id} (the question is binder ${sheet.binder} in book ${sheet.book}). ` +
  `The answers, one for each question page in order: ${JSON.stringify(
    pages.map(p => ({
      page: p.id,
      title: p.title,
      ...(p.id in sheet.answers ? { answer: aiAnswerOf(catalog, p, sheet.answers[p.id]) } : {}),
    })),
  )}`

export const ANSWER_SHEET_SETTLE = kit.defineAction({
  id: "answer-sheet-settle",
  aiDescription:
    "Done by the user's screen when the user settles the answer sheet named by on.record (only the user): submitted sends the answers to the workroom that asked (refused when an answer does not fit the questions as they are now, and when the workroom is gone: the answers stay, and the user can submit later or cancel), cancelled closes it without sending.",
  title: "Settle an answer sheet",
  target: ANSWER_SHEET.id,
  userOnly: true,
  // クエスチョンが入っているブック（画面が渡す。シートのブックと違えば断る）
  readsBooks: args => [args.book],
  args: z.strictObject({ book: BOOK, outcome: z.enum(["submitted", "cancelled"]) }),
  run: (now, args, ctx) => {
    const sheet = answering(now)
    if (!sheet) return null
    const closed: AnswerSheet = { ...sheet, state: args.outcome, settledAt: ctx.now }
    if (args.outcome === "cancelled")
      return {
        next: closed,
        result: {},
        aiEditTickets: [{ book: sheet.book, key: sheet.id, outcome: "failed" as const }],
      }
    const name = workroomName(ctx, sheet.workroom)
    if (!name) return { declined: "the workroom that asked is gone: the sheet can only be cancelled" }
    const found = sheetPages(ctx, sheet, args.book)
    if (!found || "declined" in found) return found
    for (const page of found.pages) {
      const problem = answerProblem(ctx.catalog, page, sheet.answers[page.id])
      if (problem) return { declined: problem }
    }
    return {
      next: closed,
      result: {},
      aiEditTickets: [{ book: sheet.book, key: sheet.id, outcome: "closed" as const }],
      payloads: [{ to: { workroom: name }, text: submittedText(ctx.catalog, sheet, found.pages) }],
    }
  },
})

export const ANSWER_SHEET_WITHDRAW = kit.defineAction({
  id: "answer-sheet-withdraw",
  aiDescription:
    "Withdraw an answer sheet you opened (on.record, the id answer-sheet-open returned), such as to change the questions and ask again: you can withdraw it, change the question's pages and open a new sheet in one call. Refused once the user has started answering it (wait for the answers then; when the user cancels it, no message comes), and when it is already submitted, cancelled or withdrawn.",
  title: "Withdraw an answer sheet",
  target: ANSWER_SHEET.id,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return null
    if (workroomOfActor(ctx.actor) !== now.workroom) return { declined: "only the AI that asked can withdraw it" }
    const sheet = answering(now)
    if (!sheet) return { declined: `the sheet is already ${now.state}` }
    if (Object.keys(sheet.answers).length > 0)
      return { declined: "the user has started answering it: wait for the answers" }
    return {
      next: { ...sheet, state: "withdrawn" as const, settledAt: ctx.now },
      result: {},
      aiEditTickets: [{ book: sheet.book, key: sheet.id, outcome: "closed" as const }],
    }
  },
})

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
  keeps: keepsAnswering,
})
