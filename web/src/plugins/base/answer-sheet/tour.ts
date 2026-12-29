// 使い方のツアーの間だけのアクション: 練習用の AI のアンサーシートを開く・サブミットする（窓の中だけ。誰にも送らない）
import { z } from "zod"
import { bookOf } from "../../../core/folders-books"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import { NO_RECORD } from "../../../core/records"
import { kit } from "../kit"
import { MAIL, mailNumbered, tourMailAdded } from "../mail/subject"
import { WORKROOM } from "../participant"
import { TourAISchema } from "../participant/tour-ai"
import { lastMade, NOT_MADE, TourDataArgsSchema } from "../usage-tour/usage-tour"
import { recordIn } from "../utils/record-in"
import { answerSheetOpenedBy, answerSheetOpenReads } from "./open"
import { ANSWER_RECEIPT } from "./receipt"
import { submittedSheet } from "./settle"
import { ANSWER_SHEET, answering, CONSULTING, sheetTakesAnswers } from "./sheet"

// 使い方のツアーの間に、練習用の AI の問いにサブミットする。本物のサブミット（answer-sheet-settle）と同じ物を書くが、誰にも送らない。
// 窓はどのブックの中身も持つとは限らないので、読むブックを readsPages で答える
export const TOUR_ANSWER_SHEET_SUBMIT = kit.defineAction({
  id: "tour-answer-sheet-submit",
  aiDescription:
    "Done by the user's screen when the user submits answer sheet sheet, which the practice AI opened, during a usage tour: the sheet and its question go, leaving an answer receipt, in the window only. Nothing is sent.",
  title: "Submit an answer sheet of a tour",
  target: "library",
  userOnly: true,
  windowOnly: true,
  readsPages: args => [args.book],
  permissionScope: { book: "book" },
  readsSubjects: () => [ANSWER_SHEET.id, WORKROOM.id, MAIL.id],
  writes: [ANSWER_SHEET.id, ANSWER_RECEIPT.id, MAIL.id],
  args: z.strictObject({ sheet: idRef(z.string().min(1)), book: idRef(z.string().min(1)) }),
  run: (library, args, ctx) => {
    const sheet = answering(recordIn({ record: ctx.record ?? (() => NO_RECORD) }, ANSWER_SHEET, args.sheet))
    if (!sheet || sheet.book !== args.book)
      return {
        declined: `${idInText(args.sheet)} is not an answer sheet being answered in book ${idInText(args.book)}`,
      }
    if (!sheetTakesAnswers(sheet)) return { declined: CONSULTING }
    const submitted = submittedSheet(ctx, library, sheet)
    if ("declined" in submitted) return submitted
    const { next, others } = submitted
    return { next, others, result: {} }
  },
})

// ツアー用のクエスチョンを作ったアクションが返す物
const TourQuestionSchema = z.object({ book: z.string().min(1), binder: z.string().min(1) })

// 使い方のツアーで前に作ったクエスチョンに、前に作った練習用の AI のアンサーシートを開く（クエスチョン郵便も届く）
export const TOUR_ANSWER_SHEET_OPEN = kit.defineAction({
  id: "tour-answer-sheet-open",
  title: "Open the answer sheet of a tour",
  aiDescription:
    "Open the practice AI's answer sheet on the question a usage tour made, with its question mail. matomezu does it in the window only, and it is gone when the tour ends.",
  target: ANSWER_SHEET.id,
  userOnly: true,
  windowOnly: true,
  writes: [MAIL.id],
  reads: ({ made }, _actor, _on, catalog) => {
    const asked = lastMade(made, TourQuestionSchema)
    const ai = lastMade(made, TourAISchema)
    if (asked === NOT_MADE || ai === NOT_MADE) return []
    return answerSheetOpenReads(asked.binder, { kind: "ai", workroom: { id: ai.workroom } }, catalog)
  },
  readsLibrary: ({ made }) => {
    const asked = lastMade(made, TourQuestionSchema)
    return asked === NOT_MADE ? [] : [asked.book]
  },
  args: TourDataArgsSchema,
  run: (now, { made }, ctx) => {
    if (now !== NO_RECORD) return { declined: "this opens a new answer sheet: leave on out" }
    const asked = lastMade(made, TourQuestionSchema)
    const ai = lastMade(made, TourAISchema)
    if (asked === NOT_MADE || ai === NOT_MADE)
      return { declined: "the tour has made no practice AI or no question yet, so there is nothing to open" }
    const book = ctx.library && bookOf(ctx.library, asked.book)
    if (!book) return { declined: `there is no book ${idInText(asked.book)}` }
    const opened = answerSheetOpenedBy(ctx, ai.workroom, book, asked.binder, mail =>
      tourMailAdded(mailNumbered(ctx), ai, mail),
    )
    if ("declined" in opened) return opened
    return { next: opened.sheet, others: [opened.mail], result: { sheet: opened.sheet.id, mail: opened.mail.id } }
  },
})
