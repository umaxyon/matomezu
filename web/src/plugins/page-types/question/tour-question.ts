// 使い方のツアーの間だけの、練習用の AI のクエスチョン: 前に作った練習用の AI のワーカーブックに、問いのページを 1 枚置く。
// アンサーシートとクエスチョン郵便は、次に base の tour-answer-sheet-open が足す
import type { MessageKey } from "../../../plugin-api"
import { translate } from "../../../plugin-api"
import {
  lastMade,
  NOT_MADE,
  pageAddedTo,
  TourAISchema,
  TourDataArgsSchema,
  withWorkerBook,
  workerBookReadsOf,
} from "../../base"
import { kit } from "./kit"
import { QUESTION } from "./question"

const OPTIONS = [kit.message("Tour choice: online"), kit.message("Tour choice: room")]

export const TOUR_QUESTION_MAKE = kit.defineAction({
  id: "tour-question-make",
  title: "Make the question of a tour",
  aiDescription:
    "Put a question page in the worker book of the practice AI a usage tour made. matomezu does it in the window only, and it is gone when the tour ends.",
  target: "library",
  readsPages: "meta",
  userOnly: true,
  windowOnly: true,
  permissionScope: "unknown",
  readsSubjects: workerBookReadsOf,
  args: TourDataArgsSchema,
  run: (library, { made }, ctx) => {
    const ai = lastMade(made, TourAISchema)
    if (ai === NOT_MADE) return { declined: "the tour has made no practice AI yet" }
    const say = (key: MessageKey) => translate(ctx.catalog.messages, ctx.lang, key)
    const title = say(kit.message("Tour question"))
    const fields = {
      question: say(kit.message("Tour question text")),
      choices: { pick: "one", options: OPTIONS.map(label => ({ label: say(label) })) },
    }
    const done = withWorkerBook<{ binder: string; page: string }>(library, ai.workroom, ctx, book => {
      const added = pageAddedTo(
        ctx.catalog,
        book,
        { type: QUESTION.id, title, fields, into: { newBinder: title } },
        ctx,
      )
      if ("declined" in added) return added
      const { binder, page } = added.result
      if (binder === undefined) return { declined: "no binder was made for the question" }
      return { book: added.book, result: { binder, page } }
    })
    if ("declined" in done) return done
    return { next: done.next, result: { book: done.book, ...done.result } }
  },
})
