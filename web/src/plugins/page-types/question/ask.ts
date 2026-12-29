// 利用者に問う question-ask（AI だけ）: 問うた AI のワーカーブック（引数 owner でワークルーム自身のブックも選べる）に、クエスチョン（クエスチョンのページのバインダ）を 1 回で作る（ワーカーブックが無ければ同じ書き込みで作る）。
// 問いは 5 つまで。長い説明は、同じワーカーブックのほかのページに書かせ、問いごとに説明のページ（detail）で指す。図は、同じワーカーブックのほかのページ（図面など）の一部を、問いごとに 1 つのスクラップボックスで映す（映すだけなので、図を直すときは元のページを直す）。
// 同じ書き込みで、クエスチョンにアンサーシートを開き、クエスチョン郵便を利用者に届ける（base の answerSheetOpened）。
// 同じ書き込みで、そのブックの、このワークルームがキャンセルされた・取り下げたクエスチョン（答えているシートの無い物）を消す（サブミットした物は、サブミットで消える）
import { z } from "zod"
import {
  type Book,
  findPage,
  idInText,
  idRef,
  NO_PAGE,
  NO_WORKROOM,
  type Point,
  putPage,
  type Rect,
  translate,
  walkShapes,
  workroomOfActor,
} from "../../../plugin-api"
import {
  ANSWER_SHEET,
  type AnswerSheet,
  answerSheetOpened,
  answerSheetOpenReadsSubjects,
  MAIL,
  type OpenedSheet,
  pageAddedTo,
  SCRAP_AREA_AI,
  type Scrap,
  SPOTS_FIT,
  scrapAreaRange,
  scrapSize,
  tourSpotsRefused,
  tourViewsAIDescription,
  WORKER_BOOK_OWNER,
  withWorkerBook,
  withWorkroomBook,
  workerBookReadsOf,
} from "../../base"
import {
  DETAIL_INPUT,
  NEW_CALLOUTS,
  NEW_CHOICES,
  NEW_SNIPPETS,
  QUESTION_TEXT_INPUT,
  QUESTION_TITLE_INPUT,
  TOUR,
  TOUR_DESCRIPTION,
} from "./fields"
import { kit } from "./kit"
import { choicesOf, QUESTION, SCRAP_BOX } from "./question"

export const MAX_QUESTIONS = 5
// 問いの画面の図の枠の、広い窓での幅（px）。図はこれに縮めて描く（view/FittedScrap）
const FIGURE_WIDTH = 680
// 図の大きさ（範囲 × 倍率）の上限: 枠の 2 倍。半分より小さく縮めると字が読めない（高さは枠の 4:3 の比で）
const FIGURE_MAX = { w: FIGURE_WIDTH * 2, h: FIGURE_WIDTH * 1.5 }

const SCRAP = z
  .strictObject({
    page: idRef(z.string().min(1)).describe(
      "The id of the page to show a part of (draw it first, in the same worker book)",
    ),
    area: z
      .strictObject({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() })
      .describe(SCRAP_AREA_AI),
    scale: z.number().positive().describe("How much it is enlarged (1 without it)").optional(),
  })
  .describe(
    "A figure for the question: a live view of a part of another page (nothing is copied, so change that page to change the figure)",
  )

const questionArgs = (tour: string) =>
  z.strictObject({
    title: QUESTION_TITLE_INPUT.describe("A short heading of the question"),
    question: QUESTION_TEXT_INPUT,
    choices: NEW_CHOICES.optional(),
    snippets: NEW_SNIPPETS.optional(),
    callouts: NEW_CALLOUTS.optional(),
    detail: DETAIL_INPUT.optional(),
    scrap: SCRAP.optional(),
    tour: TOUR.describe(tour).optional(),
  })

// 納品の確認で、問いの文につなげて利用者にそのまま見せる文。id だけの値は、利用者には何の事か読めないので断る（文の中に id が混じるのはよい）
const ID = /^(?:[0-9a-f]{8}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{64})$/
const onlyIds = (text: string): boolean => {
  const words = text.split(/[^\p{L}\p{N}-]+/u).filter(w => /[\p{L}\p{N}]/u.test(w))
  return words.length > 0 && words.every(w => ID.test(w))
}
const shownText = (what: string) =>
  z
    .string()
    .trim()
    .min(1)
    .refine(
      t => !onlyIds(t),
      "only an id, which the user cannot read: write it in words (put a long report in a page of the same worker book and point to it with the question's detail)",
    )
    .describe(`${what}, in words the user reads as they are, not an id`)

const askArgs = (tour: string) =>
  z.strictObject({
    title: z.string().trim().min(1).describe("The name of the question (the binder of the question pages)"),
    questions: z.array(questionArgs(tour)).min(1).max(MAX_QUESTIONS),
    owner: WORKER_BOOK_OWNER,
    review: z
      .discriminatedUnion("kind", [
        z.strictObject({ kind: z.literal("screen") }),
        z.strictObject({ kind: z.literal("document"), excerpt: shownText("The part of the document to approve") }),
        z.strictObject({
          kind: z.literal("process"),
          checked: shownText("What you checked, and how"),
          result: shownText("What came of the check"),
        }),
      ])
      .optional()
      .describe(
        "For approval before delivery only. Use one question without choices (Approve delivery / Request changes are added). For screen use scrap showing a screenshot in the worker book. Document excerpt or process check and result are appended to the question (300 characters total): put a longer report in a page of the same worker book and point to it with detail.",
      ),
  })

// 参加した AI に、参加を伝える文で先に伝える（base の aiJoinedHint）: 利用者に問うときは、いつもこのアクションとアンサーシートで問う
const JOINED_HINT = `Whenever you ask the user something (anything about your current work included, except whether it may be closed: @matomezu/base:close-request-open), ask with ${kit.name("question-ask")} (it opens an answer sheet), not with your AI program's own tool for asking the user.`

export const QUESTION_ASK = kit.defineAction({
  id: "question-ask",
  aiJoinedHint: JOINED_HINT,
  aiDescription: `Ask the user (always ask the user with this, except whether your current work may be closed: @matomezu/base:close-request-open; not with your AI program's own tool for asking the user): make a question (a binder of question pages, one for each of questions, ${MAX_QUESTIONS} at most) at the end of your worker book (owner chooses which), made with it when it does not exist yet, and opens an answer sheet on it in the same write: the user answers there, and gets a mail pointing at the first question page with it (do not send one, and do not open another sheet). When a question is about something seen (a screen, a layout, a flow, a shape), draw it first and show it with a figure (scrap), keeping the words short; use detail for what a figure cannot show (such as reasons or history). It is refused when a question's detail is not a page of that worker book. A figure (scrap) shows a part of another page of that worker book: draw it first (in the same call too, filling scrap.page). The figure is shrunk to fit about ${FIGURE_WIDTH} pixels wide (never enlarged): cut out only the part you ask about. It is refused when scrap.page is not a page of that worker book, when its area goes outside that page, or when area × scale is over ${FIGURE_MAX.w} pixels wide or ${FIGURE_MAX.h} high (split it into questions). To change a question later, withdraw its sheet first (and open a new one with @matomezu/base:answer-sheet-open after changing it) (while the user asks you about it by a note or a mark to you on its pages, fix its fields instead if asked and answer with @matomezu/base:answer-sheet-consult-answer): @matomezu/base:page-update changes a question page's title and fields (question, choices, snippets, callouts, detail, tour), and changing the page a scrap shows changes the figure. It also removes, in the same write, your questions in that book whose sheets were cancelled or withdrawn (unless a sheet on it is being answered): reopen a withdrawn question before you ask another. A submitted question goes from the book when it is submitted (its answer receipt keeps a copy of its pages). Returns book, binder, pages (the question pages' ids, in order) and sheet (the answer sheet's id).`,
  title: "Ask the user",
  target: "library",
  permissionScope: "unknown",
  readsSubjects: catalog => [...new Set([...workerBookReadsOf(catalog), ...answerSheetOpenReadsSubjects(catalog)])],
  // 同じ書き込みで、作ったクエスチョンにアンサーシートを開き、クエスチョン郵便を足す
  writes: [ANSWER_SHEET.id, MAIL.id],
  args: askArgs(TOUR_DESCRIPTION),
  describeArgs: catalog => askArgs(`${TOUR_DESCRIPTION} ${tourViewsAIDescription(catalog)}`),
  asksDeliveryReview: true,
  run: (library, args, ctx) => {
    const room = workroomOfActor(ctx.actor)
    if (room === NO_WORKROOM) return { declined: "join a workroom first: questions go in your workroom's worker book" }
    const review = args.review
    if (review && (args.owner === "workroom" || args.questions.length !== 1 || args.questions[0]?.choices))
      return { declined: "delivery review takes one question for the current work, without choices" }
    const withBook = args.owner === "workroom" ? withWorkroomBook : withWorkerBook
    const done = withBook<{ binder: string; pages: string[]; opened: OpenedSheet }>(library, room, ctx, book => {
      const sheets = (ctx.find?.(ANSWER_SHEET.id, [{ key: "book", eq: book.id }]) ?? []) as readonly AnswerSheet[]
      let next = withoutClosedQuestions(book, room, sheets)
      let binder: string | undefined
      const pages: string[] = []
      for (const q of args.questions) {
        const into = binder === undefined ? { newBinder: args.title } : { binder }
        // 説明のページが、このワーカーブックに無ければ断る
        if (q.detail !== undefined && findPage(next, q.detail) === NO_PAGE)
          return { declined: `detail ${idInText(q.detail)} is not a page of that worker book` }
        // 図の元のページも同じ（範囲を確かめられず、サブミットのあとに残す写しにも入らないため）
        const source = q.scrap ? findPage(next, q.scrap.page) : NO_PAGE
        if (q.scrap && source === NO_PAGE)
          return { declined: `scrap.page ${idInText(q.scrap.page)} is not a page of that worker book` }
        const tourRefused = q.tour ? tourSpotsRefused(q.tour) : SPOTS_FIT
        if (tourRefused !== SPOTS_FIT) return { declined: `the tour of question ${pages.length + 1}: ${tourRefused}` }
        if (review?.kind === "screen") {
          const area = q.scrap?.area
          const shown =
            source !== NO_PAGE &&
            area &&
            walkShapes(source.page).some(({ shape, at }) => {
              if (shape.item !== SCRAP_BOX) return false
              const image = shape.props as Scrap
              return (
                library.pages[image.page]?.type === "@matomezu/image:image" &&
                at.x < area.x + area.w &&
                at.y < area.y + area.h &&
                at.x + image.area.w * image.scale > area.x &&
                at.y + image.area.h * image.scale > area.y
              )
            })
          if (!shown)
            return {
              declined:
                "show a screenshot: import_image, page-create an image, place a scrap of it on a worker drawing and show that part with scrap",
            }
        }
        const evidence =
          review?.kind === "document"
            ? [review.excerpt]
            : review?.kind === "process"
              ? [review.checked, review.result]
              : []
        const choices = review
          ? {
              pick: "one",
              options: [
                { label: translate(ctx.catalog.messages, ctx.lang, kit.message("Approve delivery")) },
                { label: translate(ctx.catalog.messages, ctx.lang, kit.message("Request changes")) },
              ],
            }
          : q.choices
        const fields = {
          question: [q.question, ...evidence].join("\n\n"),
          ...(choices ? { choices } : {}),
          ...(q.snippets ? { snippets: q.snippets } : {}),
          ...(q.callouts ? { callouts: q.callouts } : {}),
          ...(q.detail ? { detail: q.detail } : {}),
          ...(q.tour ? { tour: q.tour } : {}),
        }
        const made = pageAddedTo(ctx.catalog, next, { type: QUESTION.id, title: q.title, fields, into }, ctx)
        if ("declined" in made) return made
        next = made.book
        binder ??= made.result.binder
        pages.push(made.result.page)
        if (q.scrap && source !== NO_PAGE) {
          // 範囲が元のページからはみ出したとき・図が大きすぎるときは、そう言って断る
          const declined =
            areaOutside(scrapAreaRange(ctx.catalog, source.page), q.scrap.area) ??
            figureTooLarge({ area: q.scrap.area, scale: q.scrap.scale ?? 1 })
          if (declined !== null) return { declined }
          const found = findPage(next, made.result.page)
          if (found === NO_PAGE)
            return {
              declined: `the question page ${idInText(made.result.page)} was not in the worker book after it was added; this is a fault of the action, not of the request: tell the user`,
            }
          const props = { page: q.scrap.page, area: q.scrap.area, scale: q.scrap.scale ?? 1 }
          next = putPage(next, { ...found.page, items: [{ id: ctx.newId(), item: SCRAP_BOX, x: 0, y: 0, props }] })
        }
      }
      if (binder === undefined)
        return {
          declined:
            "no binder was made for the questions; this is a fault of the action, not of the request: tell the user",
        }
      const opened = answerSheetOpened(ctx, next, binder)
      if ("declined" in opened) return opened
      if (review) {
        const page = pages[0] ? findPage(next, pages[0]) : NO_PAGE
        const choice = page === NO_PAGE ? undefined : choicesOf(page.page)?.options[0]
        if (page === NO_PAGE || !choice) return { declined: "delivery approval choice missing" }
        opened.sheet.delivery = { page: page.page.id, choice: choice.id }
      }
      return { book: next, result: { binder, pages, opened } }
    })
    if ("declined" in done) return done
    const { binder, pages, opened } = done.result
    return {
      next: done.next,
      result: { book: done.book, binder, pages, sheet: opened.sheet.id },
      others: [{ subject: ANSWER_SHEET.id, id: opened.sheet.id, record: opened.sheet }, opened.mail],
      aiEditTickets: [opened.ticket],
    }
  },
})

// ブック book から、ワークルーム room がキャンセルされたか取り下げたシートのクエスチョンを外したブック（sheets はそのブックのシートの全部）。
// 同じクエスチョンに答えているシートが在れば外さない（取り下げて開き直したクエスチョンなど）
function withoutClosedQuestions(book: Book, room: string, sheets: readonly AnswerSheet[]): Book {
  const answering = new Set(sheets.filter(s => s.state === "answering").map(s => s.binder))
  const closed = new Set(
    sheets.filter(s => s.workroom === room && s.state !== "answering" && !answering.has(s.binder)).map(s => s.binder),
  )
  if (closed.size === 0) return book
  return { ...book, lineup: book.lineup.filter(e => !(e.kind === "binder" && closed.has(e.id))) }
}

// 図の大きさ（範囲 × 倍率）が上限を超えていれば、AI への断りの文
function figureTooLarge(scrap: Pick<Scrap, "area" | "scale">): string | null {
  const size = scrapSize(scrap)
  if (size.w <= FIGURE_MAX.w && size.h <= FIGURE_MAX.h) return null
  return `the figure (area × scale, ${size.w}x${size.h}) must be at most ${FIGURE_MAX.w}x${FIGURE_MAX.h} pixels: cut out only the part you ask about, or split it into questions`
}

// 図の範囲 area が元のページで切り抜ける範囲 range からはみ出していれば、AI への断りの文（渡せる範囲と、可変ページの中身をずらした量を添える）
function areaOutside({ range, shift }: { range: Rect; shift: Point }, area: Rect): string | null {
  const inside =
    area.x >= range.x &&
    area.y >= range.y &&
    area.x + area.w <= range.x + range.w &&
    area.y + area.h <= range.y + range.h
  if (inside) return null
  const moved = shift.x !== 0 || shift.y !== 0
  return `the scrap's area must be within x ${range.x}..${range.x + range.w}, y ${range.y}..${range.y + range.h} of that page${moved ? ` (its contents were shifted by ${shift.x},${shift.y}: subtract that from the positions read_page gives)` : ""}`
}
