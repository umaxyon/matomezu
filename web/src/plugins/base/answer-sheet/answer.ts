// クエスチョンの 1 ページに答える answer-sheet-answer（利用者）
import { z } from "zod"
import type { ActionContext } from "../../../core/def/action"
import { bookOf } from "../../../core/folders-books"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import type { ItemPage } from "../../../core/placed"
import { NO_RECORD } from "../../../core/records"
import type { StageLineup } from "../../../core/schema/book"
import { kit } from "../kit"
import { answerProblem, NO_PROBLEM, questionPages } from "./question"
import { ANSWER_SHEET, type AnswerSheet, answering, CONSULTING, sheetTakesAnswers } from "./sheet"

// シート sheet の、ブック book の中のクエスチョンのページ（book がシートのブックでないか、ブックかバインダが無ければ理由）
function sheetPages(
  ctx: ActionContext,
  sheet: AnswerSheet,
  book: string,
): { book: StageLineup; pages: readonly ItemPage[] } | { declined: string } {
  if (book !== sheet.book)
    return { declined: `the question of the sheet is in book ${idInText(sheet.book)}, not ${idInText(book)}` }
  const lineup = ctx.library && bookOf(ctx.library, book)
  if (!lineup) return { declined: `there is no book ${idInText(book)}` }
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
  readsLibrary: args => [args.book],
  args: z.strictObject({
    book: idRef(z.string().min(1)),
    page: idRef(z.string().min(1)),
    answer: z.unknown().optional(),
  }),
  run: (now, args, ctx) => {
    const sheet = answering(now)
    if (!sheet)
      return {
        declined:
          now === NO_RECORD
            ? "name the answer sheet with on.record"
            : `the sheet ${idInText(now.id)} is ${now.state}, not answering`,
      }
    if (!sheetTakesAnswers(sheet)) return { declined: CONSULTING }
    const found = sheetPages(ctx, sheet, args.book)
    if ("declined" in found) return found
    const page = found.pages.find(p => p.id === args.page)
    if (!page) return { declined: `page ${idInText(args.page)} is not a question page of the sheet` }
    if (args.answer === undefined) {
      const { [args.page]: _gone, ...answers } = sheet.answers
      return { next: { ...sheet, answers }, result: {} }
    }
    const problem = answerProblem(ctx.catalog, page, args.answer)
    if (problem !== NO_PROBLEM) return { declined: problem }
    return { next: { ...sheet, answers: { ...sheet.answers, [args.page]: args.answer } }, result: {} }
  },
})
