// アンサーシート: 問いのバインダ（AI が書く見せ方）に、利用者が答えを貯める入れ物。1 回問うごとに 1 件で、送ると問うたワークルームへ答えが届く。
// 開く answer-sheet-open（AI）・答える answer-sheet-answer（利用者）・送るかキャンセルか取り下げに応じる answer-sheet-settle（利用者）・
// 取り下げる answer-sheet-withdraw（問うた AI。利用者が答え始めていれば頼みにする）・取り下げの頼みを断って答え続ける answer-sheet-keep（利用者）
import { z } from "zod"
import { NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import { bindersOf, findBinder, NO_BINDER, pagesIn } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ActionContext } from "../../../core/def/action"
import type { PermissionCheck, PermissionInput } from "../../../core/def/permission"
import type { ItemPage } from "../../../core/placed"
import type { StageLineup } from "../../../core/schema/book"
import { kit } from "../kit"
import { WORKROOM } from "../participant"
import { readerIn } from "../participant/activity"
import { workroomIn } from "../participant/workroom"
import { keyRowsIn } from "../utils/key-rows"

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // 1 ページの答えの形（書いたページのタイプのバインダだけに、アンサーシートを開ける）。schema は答えの値の形、
    // problem は、今のページに合わない答え（消えた選択肢など）か答えの無いことの理由（英語。合えば null）。答えるときと送るときに確かめる
    answer?: {
      schema: z.ZodType
      problem?(catalog: CoreCatalog, page: ItemPage, answer: unknown): string | null
    }
  }
}

// 答えている・送った・キャンセルした・取り下げた
const STATES = ["answering", "submitted", "cancelled", "withdrawn"] as const

const AnswerSheetSchema = z.strictObject({
  id: z.string().min(1),
  book: z.string().min(1), // 問いのバインダが入っているブック
  binder: z.string().min(1),
  workroom: z.string().min(1), // 問うたワークルームの id（送るときに、今の名前で送る）
  state: z.enum(STATES),
  answers: z.record(z.string(), z.unknown()), // ページの id → 答え
  withdrawAsked: z.string().optional(), // 問うた AI が取り下げを頼んだ時点（利用者が答え始めていたとき。応じるか断るまで）
  openedAt: z.string(),
  settledAt: z.string().optional(),
})
export type AnswerSheet = z.output<typeof AnswerSheetSchema>

export const ANSWER_SHEET = kit.defineSubject({
  id: "answer-sheet",
  title: "Answer sheet",
  aiDescription:
    "The user's answers to a binder of questions, one for each time it is asked (open one with answer-sheet-open). You cannot read it: the answers come to you as a message when the user submits them.",
  record: AnswerSheetSchema,
  // 問うたワークルーム（送るときに今の名前を引く）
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

// ブック book の中の、答えの形を書いたページのタイプのバインダ binder のページ（そのバインダが無いか、答えの形を書いていなければ理由）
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
    "Open an answer sheet on a binder of question pages (a binder whose page type takes answers) in book, for your workroom: the user answers the questions there and submits them, and the answers come to you as a message then (you cannot read the sheet before). To ask again after changing the questions, withdraw the open sheet first (answer-sheet-withdraw). Returns the sheet's id. Refused while the binder has a sheet the user has not settled, and when you are not in a workroom.",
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
            ? `the binder has answer sheet ${open.id} you opened, which the user has not settled: withdraw it (answer-sheet-withdraw on that record) to ask again`
            : `the binder has answer sheet ${open.id} another workroom opened, which the user has not settled: wait until the user settles it`,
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

// シート sheet の、ブック book の中の問いのページ（book がシートのブックでなければ null、ブックかバインダが無ければ理由）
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
  // 問いのバインダが入っているブック（画面が渡す。シートのブックと違えば断る）
  readsBooks: args => [args.book],
  args: z.strictObject({ book: BOOK, page: z.string().min(1), answer: z.unknown().optional() }),
  run: (now, args, ctx) => {
    const sheet = answering(now)
    if (!sheet) return null
    const found = sheetPages(ctx, sheet, args.book)
    if (!found || "declined" in found) return found
    const page = found.pages.find(p => p.id === args.page)
    if (!page) return { declined: `page ${args.page} is not a question of the sheet` }
    if (args.answer === undefined) {
      const { [args.page]: _gone, ...answers } = sheet.answers
      return { next: { ...sheet, answers }, result: {} }
    }
    const problem = answerProblem(ctx.catalog, page, args.answer)
    if (problem) return { declined: problem }
    return { next: { ...sheet, answers: { ...sheet.answers, [args.page]: args.answer } }, result: {} }
  },
})

// 問うた AI へ送る文（英語）
const submittedText = (sheet: AnswerSheet, pages: readonly ItemPage[]): string =>
  `The user submitted answer sheet ${sheet.id} (the questions are binder ${sheet.binder} in book ${sheet.book}). ` +
  `The answers, one for each question page in order: ${JSON.stringify(
    pages.map(p => ({ page: p.id, title: p.title, ...(p.id in sheet.answers ? { answer: sheet.answers[p.id] } : {}) })),
  )}`
const withdrawnText = (sheet: AnswerSheet): string =>
  `The user agreed to withdraw answer sheet ${sheet.id} (binder ${sheet.binder} in book ${sheet.book}); its answers are gone. You can open a new one on the binder.`
const keptText = (sheet: AnswerSheet): string =>
  `The user keeps answering answer sheet ${sheet.id} (binder ${sheet.binder} in book ${sheet.book}) instead of withdrawing it. Wait for the answers.`

export const ANSWER_SHEET_SETTLE = kit.defineAction({
  id: "answer-sheet-settle",
  aiDescription:
    "Done by the user's screen when the user settles the answer sheet named by on.record (only the user): submitted sends the answers to the workroom that asked (refused when an answer does not fit the questions as they are now, and when the workroom or its AI is gone: the answers stay, and the user can submit later or cancel), cancelled closes it without sending, withdrawn agrees to the withdrawal its AI asked for and sends that.",
  title: "Settle an answer sheet",
  target: ANSWER_SHEET.id,
  userOnly: true,
  // 問いのバインダが入っているブック（画面が渡す。シートのブックと違えば断る）
  readsBooks: args => [args.book],
  args: z.strictObject({ book: BOOK, outcome: z.enum(["submitted", "cancelled", "withdrawn"]) }),
  run: (now, args, ctx) => {
    const sheet = answering(now)
    if (!sheet) return null
    const { withdrawAsked: _asked, ...rest } = sheet
    const closed: AnswerSheet = { ...rest, state: args.outcome, settledAt: ctx.now }
    if (args.outcome === "cancelled")
      return {
        next: closed,
        result: {},
        aiEditTickets: [{ book: sheet.book, key: sheet.id, outcome: "failed" as const }],
      }
    const name = workroomName(ctx, sheet.workroom)
    if (args.outcome === "withdrawn") {
      if (!sheet.withdrawAsked) return { declined: "its AI has not asked to withdraw it" }
      return {
        next: { ...closed, answers: {} },
        result: {},
        aiEditTickets: [{ book: sheet.book, key: sheet.id, outcome: "closed" as const }],
        ...(name
          ? { payloads: [{ to: { workroom: name }, text: withdrawnText(sheet), noRecipient: "skip" as const }] }
          : {}),
      }
    }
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
      payloads: [{ to: { workroom: name }, text: submittedText(sheet, found.pages) }],
    }
  },
})

export const ANSWER_SHEET_WITHDRAW = kit.defineAction({
  id: "answer-sheet-withdraw",
  aiDescription:
    "Withdraw an answer sheet you opened (on.record, the id answer-sheet-open returned) that the user has not settled, such as to ask again after changing the questions. When the user has not answered any question yet, it is withdrawn at once (returns withdrawn: true; you can open a new one in the same call). When the user has started answering, the user is asked instead (returns withdrawn: false), and a message tells you later: the user withdrew it, keeps answering, or submitted the answers. When the user cancels the sheet, no message comes. Refused when the sheet is already settled.",
  title: "Withdraw an answer sheet",
  target: ANSWER_SHEET.id,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === "none") return null
    if (workroomOfActor(ctx.actor) !== now.workroom) return { declined: "only the AI that asked can withdraw it" }
    const sheet = answering(now)
    if (!sheet) return { declined: `the sheet is already ${now.state}` }
    if (Object.keys(sheet.answers).length > 0)
      return { next: { ...sheet, withdrawAsked: ctx.now }, result: { withdrawn: false } }
    return {
      next: { ...sheet, state: "withdrawn" as const, settledAt: ctx.now },
      result: { withdrawn: true },
      aiEditTickets: [{ book: sheet.book, key: sheet.id, outcome: "closed" as const }],
    }
  },
})

export const ANSWER_SHEET_KEEP = kit.defineAction({
  id: "answer-sheet-keep",
  aiDescription:
    "Done by the user's screen when the user turns down the withdrawal the AI asked for on the answer sheet named by on.record and keeps answering (only the user); its AI is told.",
  title: "Keep answering",
  target: ANSWER_SHEET.id,
  userOnly: true,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    const sheet = answering(now)
    if (!sheet?.withdrawAsked) return null
    const { withdrawAsked: _asked, ...kept } = sheet
    const name = workroomName(ctx, sheet.workroom)
    return {
      next: kept,
      result: {},
      ...(name ? { payloads: [{ to: { workroom: name }, text: keptText(sheet), noRecipient: "skip" as const }] } : {}),
    }
  },
})

// 確かめ c が、利用者が答えているシートのバインダを、そのブックから無くして（ゴミ箱に入れる・消す・ほかへ動かす）いないか
function keepsOpenSheets(c: PermissionCheck, input: PermissionInput): boolean {
  if (c.kind !== "folder" || !c.before) return true
  const after =
    c.after && c.changes.place !== "trashed" ? new Set(bindersOf(c.after).map(b => b.id)) : new Set<string>()
  return bindersOf(c.before)
    .map(b => b.id)
    .filter(b => !after.has(b))
    .every(
      binder =>
        input.read.find(ANSWER_SHEET.id, [
          { key: "binder", eq: binder },
          { key: "state", eq: "answering" },
        ]).length === 0,
    )
}

export const OPEN_ANSWER_SHEET = kit.definePermission({
  id: "open-answer-sheet",
  title: "A binder being answered cannot be removed",
  aiDescription:
    "the binder has an answer sheet the user has not settled; the user submits or cancels it first (the AI that asked can withdraw it with answer-sheet-withdraw)",
  readsSubjects: () => [ANSWER_SHEET.id],
  denies: () => false,
  keeps: keepsOpenSheets,
})
