// アンサーシートをサブミットかキャンセルする answer-sheet-settle（利用者）。サブミットすると、シートとクエスチョンが消えてアンサー控えが残り、問うたワークルームへ答えが届く
import { z } from "zod"
import { findBinder, NO_BINDER } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ActionContext } from "../../../core/def/action"
import type { Library } from "../../../core/folders"
import { bookOf } from "../../../core/folders-books"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import type { ItemPage } from "../../../core/placed"
import { NO_RECORD, REMOVED } from "../../../core/records"
import type { Book } from "../../../core/schema/book"
import { kit } from "../kit"
import type { Mail } from "../mail/mail"
import { MAIL } from "../mail/subject"
import { WORKROOM } from "../participant"
import { workroomIn } from "../participant/workroom"
import { recordIn } from "../utils/record-in"
import { readerIn } from "../utils/record-readers"
import { withBook } from "../utils/with-book"
import { aiAnswerOf, answerProblem, NO_PROBLEM, questionPages } from "./question"
import { QUESTION_MAIL, questionMailOf } from "./question-mail"
import { ANSWER_RECEIPT, type AnswerReceipt, type SentAnswer } from "./receipt"
import { ANSWER_SHEET, type AnswerSheet, answerAssets, answering, CONSULTING, sheetTakesAnswers } from "./sheet"

// 問うたワークルームの今の名前（無ければ undefined）
const workroomName = (ctx: ActionContext, id: string): string | undefined => {
  const room = workroomIn(readerIn(ctx), id)
  return room === NO_RECORD ? undefined : room.name
}

// サブミットするシート sheet の、問うた AI へ送る答え（クエスチョンのページ pages の順に、ページの名前と、タイプの aiAnswer を通した答えと、答えが指す画像）
const sentAnswers = (catalog: CoreCatalog, sheet: AnswerSheet, pages: readonly ItemPage[]): SentAnswer[] =>
  pages.map(p => {
    if (!(p.id in sheet.answers)) return { page: p.id, title: p.title }
    const answer = sheet.answers[p.id]
    const images = answerAssets(catalog, p.type, answer)
    return {
      page: p.id,
      title: p.title,
      answer: aiAnswerOf(catalog, p, answer),
      ...(images.length > 0 ? { images: [...images] } : {}),
    }
  })

// 問うた AI へ送る、サブミットした答えの文（英語。アンサー控え receipt から）
const submittedText = (receipt: AnswerReceipt): string =>
  `The user submitted answer sheet ${idInText(receipt.id)} (the question "${receipt.title}" in book ${idInText(receipt.book)}, which is gone from the book now: the answer receipt keeps a copy of its pages, shown as read_page shows a page). ` +
  `The answers, one for each question page in order: ${JSON.stringify(receipt.sent.map(a => ({ ...a, page: idInText(a.page), ...(a.images ? { images: a.images.map(idInText) } : {}) })))}`

// 問うた AI へ送る、利用者がシートを取り消した文（英語）
const cancelledText = (sheet: AnswerSheet): string =>
  `The user cancelled answer sheet ${idInText(sheet.id)} (the question is binder ${idInText(sheet.binder)} in book ${idInText(sheet.book)}): no answers come.`

export const ANSWER_SHEET_SETTLE = kit.defineAction({
  id: "answer-sheet-settle",
  aiDescription:
    "Done by the user's screen when the user settles answer sheet sheet (only the user): submitted sends the answers to the workroom that asked, and the sheet and its question (the binder in book) go, leaving an answer receipt with the sheet's id that keeps the answers and a copy of the question pages (refused when an answer does not fit the questions as they are now, and when the workroom is gone: the answers stay, and the user can submit later or cancel), cancelled closes it and tells the workroom that asked that it was cancelled.",
  title: "Settle an answer sheet",
  target: "library",
  userOnly: true,
  // サブミットは問いのページを読む。取り消しはページを読まない（窓は、どのブックの中身も持つとは限らない）
  readsPages: args => (args.outcome === "submitted" ? [args.book] : []),
  // サブミットで変えるのは、クエスチョンが入っているブック
  permissionScope: { book: "book" },
  readsSubjects: () => [ANSWER_SHEET.id, WORKROOM.id, MAIL.id],
  writes: [ANSWER_SHEET.id, ANSWER_RECEIPT.id, MAIL.id],
  // book はクエスチョンが入っているブック（画面が渡す。シートのブックと違えば断る）
  args: z.strictObject({
    sheet: z.string().min(1),
    book: idRef(z.string().min(1)),
    outcome: z.enum(["submitted", "cancelled"]),
  }),
  run: (library, args, ctx) => {
    const read = recordIn({ record: ctx.record ?? (() => NO_RECORD) }, ANSWER_SHEET, args.sheet)
    const sheet = answering(read)
    if (!sheet)
      return {
        declined:
          read === NO_RECORD
            ? `no such answer sheet: ${idInText(args.sheet)}`
            : `the sheet ${idInText(args.sheet)} is ${read.state}, not answering`,
      }
    if (sheet.book !== args.book)
      return { declined: `the question of the sheet is in book ${idInText(sheet.book)}, not ${idInText(args.book)}` }
    const name = workroomName(ctx, sheet.workroom)
    const closed = { subject: ANSWER_SHEET.id, book: sheet.book, key: sheet.id, outcome: "closed" as const }
    if (args.outcome === "submitted" && !sheetTakesAnswers(sheet)) return { declined: CONSULTING }
    if (args.outcome === "cancelled")
      return {
        next: library,
        others: [
          {
            subject: ANSWER_SHEET.id,
            id: sheet.id,
            record: { ...sheet, state: "cancelled" as const, settledAt: ctx.now },
          },
        ],
        result: {},
        aiEditTickets: [closed],
        // 問うたワークルームが消えているか、AI が入っていなければ、送らずに閉じる（出直した AI は、参加の文の答え待ちにこのシートが無いことで分かる）
        ...(name
          ? { payloads: [{ to: { workroom: name }, text: cancelledText(sheet), noRecipient: "skip" as const }] }
          : {}),
      }
    if (!name) return { declined: "the workroom that asked is gone: the sheet can only be cancelled" }
    const submitted = submittedSheet(ctx, library, sheet)
    if ("declined" in submitted) return submitted
    const { receipt, ...written } = submitted
    return {
      ...written,
      result: {},
      aiEditTickets: [closed],
      payloads: [{ to: { workroom: name }, text: submittedText(receipt) }],
    }
  },
})

export interface SubmittedSheet {
  receipt: AnswerReceipt
  next: Library
  others: (
    | { subject: typeof ANSWER_SHEET.id; id: string; record: typeof REMOVED }
    | { subject: typeof ANSWER_RECEIPT.id; id: string; record: AnswerReceipt }
    | { subject: typeof MAIL.id; id: string; record: Mail }
  )[]
}

// シート sheet をサブミットした物: クエスチョンを外した書庫と、一緒に変えるレコードと、残すアンサー控え（サブミットできなければ断りの文）
export function submittedSheet(
  ctx: ActionContext,
  library: Library,
  sheet: AnswerSheet,
): SubmittedSheet | { declined: string } {
  const book = bookOf(library, sheet.book)
  if (!book) return { declined: `there is no book ${idInText(sheet.book)}` }
  const pages = questionPages(ctx.catalog, book, sheet.binder)
  if (typeof pages === "string") return { declined: pages }
  for (const page of pages) {
    const problem = answerProblem(ctx.catalog, page, sheet.answers[page.id])
    if (problem !== NO_PROBLEM) return { declined: problem }
  }
  const binder = findBinder(book, sheet.binder)
  // シートとクエスチョンは消え、同じ書き込みで、同じ id のアンサー控えに答えとクエスチョンのページの写しを残す
  // （同じクエスチョンのほかのシート（取り下げた物など）は、クエスチョンと一緒に core が消す）
  const receipt: AnswerReceipt = {
    id: sheet.id,
    book: sheet.book,
    title: binder === NO_BINDER ? "" : binder.title,
    workroom: sheet.workroom,
    answers: sheet.answers,
    sent: sentAnswers(ctx.catalog, sheet, pages),
    openedAt: sheet.openedAt,
    submittedAt: ctx.now,
    pages: [...pages],
  }
  return {
    receipt,
    next: withoutBinder(library, book, sheet.binder),
    others: [
      { subject: ANSWER_SHEET.id, id: sheet.id, record: REMOVED },
      { subject: ANSWER_RECEIPT.id, id: receipt.id, record: receipt },
      ...questionMailsOf(ctx, sheet).map(({ to: _, ...mail }) => ({ subject: MAIL.id, id: mail.id, record: mail })),
    ],
  }
}

// シート sheet のクエスチョン郵便（行き先がそのクエスチョンの物。サブミットで、行き先を外す）
const questionMailsOf = (ctx: ActionContext, sheet: AnswerSheet): readonly Mail[] =>
  ((ctx.find?.(MAIL.id, [{ key: "to", eq: sheet.book }]) ?? []) as readonly Mail[]).filter(
    m => m.mail === QUESTION_MAIL.id && m.to !== undefined && questionMailOf(m.props)?.sheet === sheet.id,
  )

// 書庫 library の、ブック book からバインダ binder（と中のページ）を外した書庫
const withoutBinder = (library: Library, book: Book, binder: string): Library =>
  withBook(library, { ...book, lineup: book.lineup.filter(e => !(e.kind === "binder" && e.id === binder)) })
