// アンサーシート: クエスチョン（答えの形を書いたページのタイプのバインダ。AI が書く）に、利用者が答えを貯める入れ物。1 回問うごとに 1 件で、サブミットすると問うたワークルームへ答えが届く。
// 開く answer-sheet-open（AI）・答える answer-sheet-answer（利用者）・サブミットかキャンセル answer-sheet-settle（利用者）・
// 取り下げる answer-sheet-withdraw（問うた AI。利用者が答え始める前だけ）。答えている間のクエスチョンは、認可ステップ answering-binder が守る。
// クエスチョンのページは AI だけが書く（利用者は作れず、名前・中身も変えられない。置き場所だけ動かせる）。答えの形を書いたタイプは AI 書きのタイプ（pages/ai-written.ts）で、
// 作る・中身を変えるは認可ステップ ai-written が、名前を変える・1 枚だけ消すは question-by-ai が守る（answering-binder と question-by-ai は permission.ts）
import { z } from "zod"
import { type Actor, isAI, NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import { findBinder, NO_BINDER, pagesIn } from "../../../core/book"
import type { CoreCatalog, IrreversibleTypeDef } from "../../../core/core-catalog"
import type { ActionContext, AnyRecordRead, RecordRead } from "../../../core/def/action"
import type { Migrations } from "../../../core/def/migrate"
import type { Library } from "../../../core/folders"
import { bookOf } from "../../../core/folders-books"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import type { ItemPage } from "../../../core/placed"
import { NO_RECORD, REMOVED } from "../../../core/records"
import type { Book, StageLineup } from "../../../core/schema/book"
import { kit } from "../kit"
import type { Mail } from "../mail/mail"
import {
  MAIL,
  MAIL_SENDER_SUBJECTS,
  mailAdded,
  mailNumbered,
  type NewMail,
  readsMailSender,
  tourMailAdded,
} from "../mail/subject"
import { WORKROOM } from "../participant"
import { workRecordNameOf, workRecordNameReadsOf, workRecordTitleOf } from "../participant/activity"
import { TourAISchema } from "../participant/tour-ai"
import { workroomIn } from "../participant/workroom"
import { lastMade, NOT_MADE, TourDataArgsSchema } from "../usage-tour/usage-tour"
import { indexKeyRowsIn } from "../utils/index-key-rows"
import { recordIn } from "../utils/record-in"
import { readerIn } from "../utils/record-readers"
import { withBook } from "../utils/with-book"
import { QUESTION_MAIL, type QuestionMailProps, questionMailOf } from "./question-mail"
import { ANSWER_RECEIPT, type AnswerReceipt, type SentAnswer } from "./receipt"
import {
  ANSWER_SHEET,
  type AnswerSheet,
  answerAssets,
  consultStage,
  NO_CONSULT,
  type SheetConsult,
  sheetTakesAnswers,
} from "./sheet"

export {
  type ConsultCopy,
  consultCopyOf,
  FOLLOW_CONSULT_ASK,
  FOLLOW_CONSULT_SEEN,
  NOT_CONSULT_ANNOTATION,
} from "./consult"
export {
  ANSWERING_BINDER,
  ASKS_DELIVERY_REVIEW_CHECK,
  CONSULT_MARK,
  QUESTION_BY_AI,
  SHEET_OPENED_BY_ASKER,
} from "./permission"
export { INBOX_QUESTION, QUESTION_MAIL } from "./question-mail"
export {
  ANSWER_RECEIPT,
  type AnswerReceipt,
  type AnswerReceiptRow,
  type AskedState,
  askedPages,
  askedStateOf,
  isAnswerReceipt,
  latestReceipt,
  latestSheet,
  NO_ANSWER_RECEIPT,
  NO_ANSWER_SHEET,
  NO_ASKED_PAGES,
  type SheetOrReceipt,
} from "./receipt"
export {
  ANSWER_SHEET,
  type AnswerSheet,
  type ConsultStage,
  consultStage,
  NO_CONSULT,
  type SheetConsult,
  type SheetReply,
  sheetTakesAnswers,
} from "./sheet"

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // 1 ページの答えの形（書いたページのタイプのバインダだけを、クエスチョンにしてアンサーシートを開ける）。schema は答えの値の形、
    // problem は、今のページに合わない答え（消えた選択肢など）か答えの無いことの理由（英語。合えば NO_PROBLEM）。答えるときとサブミットするときに確かめる。
    // aiAnswer は、サブミットで AI に送る答えの形（選んだ選択肢の id に文を添えるなど、ページを読み直さずに分かる形。無ければ答えのまま）。答えの無いページには呼ばない。
    // assetsOf は、答えが指すアセット（添えた画像。アンサーシートと控えが数え、AI に送る答えには base が images として添えるので、aiAnswer には載せない）。形に合わない答えには投げる。
    // migrate は、ページのタイプの定義の版ごとの、前の版の答えを次の版の形にする関数（答えの形を変えない版は書かない。アンサー控えの写しを移し替えるときに、その答えにも当てる）
    answer?: {
      schema: z.ZodType
      migrate?: Migrations
      problem?(catalog: CoreCatalog, page: ItemPage, answer: unknown): string | typeof NO_PROBLEM // 答えていないページには answer に NO_ANSWER を渡す
      aiAnswer?(page: ItemPage, answer: unknown): unknown
      assetsOf?(answer: unknown): readonly string[]
    }
  }
}

// 戻せないタイプの決め: 答えの形を書いたタイプ（クエスチョンのタイプ）。クエスチョンは AI が作る物なので、作るのも消すのも、AI が中を直すのも画面の履歴に入れない
export const QUESTION_TYPES: IrreversibleTypeDef = type => type.answer !== undefined

// バインダのページのタイプ pageType で、そのバインダがクエスチョンか
export const isQuestionType = (catalog: Pick<CoreCatalog, "pageTypes">, pageType: string | undefined): boolean => {
  const def = pageType === undefined ? undefined : catalog.pageTypes.get(pageType)
  return def !== undefined && QUESTION_TYPES(def)
}

// 答えていないページの答え（タイプの answer.problem に渡す）
export const NO_ANSWER: unique symbol = Symbol("no answer")

// 答えがページの今の問いに合う（タイプの answer.problem が返す）
export const NO_PROBLEM: unique symbol = Symbol("no problem")

// ページのタイプが答えの形を書いていれば、その形
const answerOf = (catalog: CoreCatalog, page: ItemPage) => catalog.pageTypes.get(page.type)?.answer

// 答え answer が、ページ page の今の問いに合わない理由（合えば NO_PROBLEM。答えの形を書いていないタイプのページなら、その旨）
function answerProblem(catalog: CoreCatalog, page: ItemPage, answer: unknown): string | typeof NO_PROBLEM {
  const def = answerOf(catalog, page)
  if (!def) return `page ${idInText(page.id)} takes no answer`
  if (answer !== undefined && !def.schema.safeParse(answer).success)
    return `the answer to page ${idInText(page.id)} is not in the shape its page type takes`
  return def.problem?.(catalog, page, answer === undefined ? NO_ANSWER : answer) ?? NO_PROBLEM
}

// ブック book の中の、クエスチョン binder のページ（そのバインダが無いか、答えの形を書いたタイプのバインダでなければ理由）
function questionPages(catalog: CoreCatalog, book: StageLineup, binder: string): readonly ItemPage[] | string {
  const found = findBinder(book, binder)
  if (found === NO_BINDER) return `there is no binder ${idInText(binder)} in book ${idInText(book.id)}`
  if (!catalog.pageTypes.get(found.pageType)?.answer) return `the pages of binder ${idInText(binder)} take no answers`
  return pagesIn(book, binder)
}

// 利用者が答えている途中のシート（閉じた物は変えない）
const answering = (now: AnswerSheet | typeof NO_RECORD): AnswerSheet | undefined =>
  now !== NO_RECORD && now.state === "answering" ? now : undefined

// 問うたワークルームの今の名前（無ければ undefined）
const workroomName = (ctx: ActionContext, id: string): string | undefined => {
  const room = workroomIn(readerIn(ctx), id)
  return room === NO_RECORD ? undefined : room.name
}

const BOOK = idRef(z.string().min(1))

// 問うた AI に相談している間に、答える・サブミットするのを断る文
const CONSULTING = `the user is asking the AI that asked about the question: the user cannot answer or submit it until that AI answers (${kit.name("answer-sheet-consult-answer")}) or the user stops asking`

export const ANSWER_SHEET_OPEN = kit.defineAction({
  id: "answer-sheet-open",
  aiDescription:
    "Open an answer sheet on a question, a binder of question pages (a binder whose page type takes answers) in book, for your workroom (an action that makes a question and opens its sheet in the same write, as its description tells, needs none: use this to ask again after withdrawing a sheet): the user answers the questions there and submits them, and the answers come to you as a message then (you cannot read the sheet; once submitted, the answers stay in an answer receipt with the sheet's id, which you can read with read_records); when the user cancels it instead, a message tells you so (do not ask it again unless the user asks you to). The user gets a question mail pointing at the first question page with it (you do not send a mail). While the sheet is open, the question cannot leave its book and you cannot change its pages, except while the user asks you about it (a note or a mark to you on its pages: answer it with answer-sheet-consult-answer, fixing the pages in the same call if needed; marking it read does not end the asking). To change the questions otherwise, withdraw the sheet first (answer-sheet-withdraw, only until the user starts answering): you can withdraw it, change the pages and open a new sheet in one call. Returns the sheet's id. Refused while the binder has a sheet the user has not submitted or cancelled, and when you are not in a workroom.",
  title: "Open an answer sheet",
  target: ANSWER_SHEET.id,
  // 同じバインダのシートの、索引キーだけ（答えている物があれば断る）と、クエスチョン郵便を足すのに読む物（郵便箱の索引キーと、送り手のワークルーム）
  // 郵便の本文に出す、送り手のワークルームの今の作業の名前を引くのに読む種類も
  reads: (args, actor, _on, catalog) => answerSheetOpenReads(args.binder, actor, catalog),
  readsLibrary: args => [args.book],
  writes: [MAIL.id],
  args: z.strictObject({ book: BOOK, binder: idRef(z.string().min(1)) }),
  run: (now, args, ctx) => {
    if (now !== NO_RECORD) return { declined: "this opens a new answer sheet: leave on out" }
    const book = ctx.library && bookOf(ctx.library, args.book)
    if (!book) return { declined: `there is no book ${idInText(args.book)}` }
    const opened = answerSheetOpened(ctx, book, args.binder)
    if ("declined" in opened) return opened
    const { subject: _, ...ticket } = opened.ticket
    return {
      next: opened.sheet,
      others: [opened.mail],
      result: { sheet: opened.sheet.id },
      aiEditTickets: [ticket],
    }
  },
})

// answer-sheet-open が読む物: 同じバインダのシートの索引キー（答えている物があれば断る）と、
// クエスチョン郵便を足すのに読む物（郵便箱の索引キーと、送り手のワークルーム）と、郵便の本文に出す、送り手のワークルームの今の作業の名前を引くのに読む種類
const answerSheetOpenReads = (binder: string, actor: Actor, catalog: CoreCatalog): readonly RecordRead[] =>
  [
    { subject: ANSWER_SHEET.id, where: [{ key: "binder", eq: binder }], keysOnly: true },
    ...readsMailSender(actor),
    ...workRecordNameReadsOf(catalog).map((subject): AnyRecordRead => ({ subject, where: [] })),
  ] as readonly RecordRead[]

// 書庫が対象のアクションが、アンサーシートを開くのに読む種類（読む id が読んだ中身で決まるので、種類ごと）
export const answerSheetOpenReadsSubjects = (catalog: CoreCatalog): readonly string[] => [
  ANSWER_SHEET.id,
  ...MAIL_SENDER_SUBJECTS,
  ...workRecordNameReadsOf(catalog),
]

// バインダ binderId に答えている途中のシート（id と問うたワークルーム）。種類が対象のアクションは reads の索引キーから、書庫が対象のアクションは readsSubjects で読む
function answeringSheetOf(ctx: ActionContext, binderId: string): { id: string; workroom: string } | undefined {
  if (ctx.keys) {
    const row = indexKeyRowsIn(ctx, ANSWER_SHEET.id).find(
      s => s.keys.binder === binderId && s.keys.state === "answering",
    )
    return row && { id: row.id, workroom: String(row.keys.workroom) }
  }
  const found = (ctx.find?.(ANSWER_SHEET.id, [
    { key: "binder", eq: binderId },
    { key: "state", eq: "answering" },
  ]) ?? []) as readonly AnswerSheet[]
  return found[0]
}

// 開いたアンサーシート: シート、同じ書き込みで足すクエスチョン郵便（others に入れる形）、開いたと記す AI 編集チケットの変え方
export interface OpenedSheet {
  sheet: AnswerSheet
  mail: { subject: typeof MAIL.id; id: string; record: Mail }
  ticket: { subject: typeof ANSWER_SHEET.id; book: string; key: string; outcome: "open" }
}

// ブック book のクエスチョン（バインダ binder）に、行った AI のワークルームのアンサーシートを開いた物（開けなければ断りの文）。
// answer-sheet-open と、同じ書き込みでクエスチョンを作って開くアクション（question-ask）が使う。base 以外のプラグインのアクションが書けるのは、これで作ったシートと郵便だけ（認可ステップ sheet-opened-by-asker）
export function answerSheetOpened(
  ctx: ActionContext,
  book: Book,
  binderId: string,
): OpenedSheet | { declined: string } {
  const room = workroomOfActor(ctx.actor)
  if (room === NO_WORKROOM)
    return { declined: "you are not in a workroom: only an AI in a workroom opens an answer sheet" }
  return answerSheetOpenedBy(ctx, room, book, binderId, mail => mailAdded(mailNumbered(ctx), mail))
}

// answerSheetOpened の中身（問うたワークルーム room と、その AI からの郵便を足す関数 addMail を、アクターから決めずに受け取る）
function answerSheetOpenedBy(
  ctx: ActionContext,
  room: string,
  book: Book,
  binderId: string,
  addMail: (mail: NewMail) => ReturnType<typeof mailAdded>,
): OpenedSheet | { declined: string } {
  const pages = questionPages(ctx.catalog, book, binderId)
  if (typeof pages === "string") return { declined: pages }
  const open = answeringSheetOf(ctx, binderId)
  if (open)
    return {
      declined:
        open.workroom === room
          ? `the binder has answer sheet ${idInText(open.id)} you opened, which the user has not submitted or cancelled (it may have been opened with the question: then the user has it already): withdraw it (${kit.name("answer-sheet-withdraw")} on that record) to ask again`
          : `the binder has answer sheet ${idInText(open.id)} another workroom opened, which the user has not submitted or cancelled: wait until the user does`,
    }
  const binder = findBinder(book, binderId)
  if (binder === NO_BINDER) return { declined: `there is no binder ${idInText(binderId)} in the book` }
  const id = ctx.newId()
  const sheet: AnswerSheet = {
    id,
    book: book.id,
    binder: binderId,
    pageType: binder.pageType,
    workroom: room,
    state: "answering",
    answers: {},
    openedAt: ctx.now,
  }
  // 同じ書き込みで、クエスチョンの最初のページを指すクエスチョン郵便を足す
  const first = pages[0]
  const from = workroomName(ctx, room)
  if (!first) return { declined: `the binder ${idInText(binderId)} has no question pages` }
  if (!from) return { declined: `your workroom ${idInText(room)} is not there` }
  const read = readerIn(ctx)
  const asker = workroomIn(read, room)
  const work = asker === NO_RECORD ? undefined : asker.work
  const workName = work ? workRecordNameOf(ctx.catalog, read, work) : undefined
  const mail = addMail({
    mail: QUESTION_MAIL.id,
    from,
    sentAt: ctx.now,
    to: { book: book.id, page: first.id },
    props: {
      sheet: id,
      title: binder.title,
      ...(workName ? { workTitle: workRecordTitleOf(workName) } : {}),
    } satisfies QuestionMailProps,
  })
  if ("declined" in mail) return mail
  return {
    sheet,
    mail: { subject: MAIL.id, id: mail.next.id, record: mail.next },
    ticket: { subject: ANSWER_SHEET.id, book: book.id, key: id, outcome: "open" },
  }
}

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
  args: z.strictObject({ book: BOOK, page: idRef(z.string().min(1)), answer: z.unknown().optional() }),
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

// ページ page の答え answer を、AI に送る形にした物（タイプが aiAnswer を書いていなければ答えのまま）
const aiAnswerOf = (catalog: CoreCatalog, page: ItemPage, answer: unknown): unknown => {
  const def = answerOf(catalog, page)
  return def?.aiAnswer ? def.aiAnswer(page, answer) : answer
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
  args: z.strictObject({ sheet: z.string().min(1), book: BOOK, outcome: z.enum(["submitted", "cancelled"]) }),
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

interface SubmittedSheet {
  receipt: AnswerReceipt
  next: Library
  others: (
    | { subject: typeof ANSWER_SHEET.id; id: string; record: typeof REMOVED }
    | { subject: typeof ANSWER_RECEIPT.id; id: string; record: AnswerReceipt }
    | { subject: typeof MAIL.id; id: string; record: Mail }
  )[]
}

// シート sheet をサブミットした物: クエスチョンを外した書庫と、一緒に変えるレコードと、残すアンサー控え（サブミットできなければ断りの文）
function submittedSheet(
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
  args: z.strictObject({ sheet: idRef(z.string().min(1)), book: BOOK }),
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

export const ANSWER_SHEET_WITHDRAW = kit.defineAction({
  id: "answer-sheet-withdraw",
  aiDescription:
    "Withdraw an answer sheet you opened (on.record, the id answer-sheet-open returned), such as to change the questions and ask again: you can withdraw it, change the question's pages and open a new sheet in one call. Refused once the user has started answering it (wait for the answers then; when the user cancels it, you are told so), and when it is already cancelled or withdrawn (a submitted sheet is gone: its answers are in the answer receipt with its id).",
  title: "Withdraw an answer sheet",
  target: ANSWER_SHEET.id,
  args: z.strictObject({}),
  run: (now, _args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the answer sheet to withdraw with on.record" }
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

// AI の答え 1 つ: 答える相談の伝言・マークの id、答えの文、続きをコンソールで話すか
const ConsultAnswerSchema = z.strictObject({
  note: z.string().min(1),
  text: z.string().trim().min(1),
  continueIn: z.literal("aiUi").optional(),
})

// 相談 c に答え reply を足した相談（コンソールで話すと添えたら talking、ほかは answered）
const replied = (c: SheetConsult, text: string, continueIn: "aiUi" | undefined): SheetConsult => ({
  ...c,
  state: continueIn ? "talking" : "answered",
  replies: [...(c.replies ?? []), { text, ...(continueIn ? { continueIn } : {}) }],
})

// AI が答えられる相談の段（読んでいない・読んだ・コンソールで話している）
const OPEN_CONSULT: readonly SheetConsult["state"][] = ["asking", "seen", "talking"]

export const ANSWER_SHEET_CONSULT_ANSWER = kit.defineAction({
  id: "answer-sheet-consult-answer",
  aiDescription:
    "Answer the user, who asked you about the question of an answer sheet you opened (on.record) with notes or marks to you on its pages (a mark has no text: look at what it is on again). answers: for each, note (the id of the note or mark) and text (your answer, short, shown to the user under the question's title). While the user asks, the user cannot answer the question, and only you can change the contents of its pages (page-update: question, choices, snippets, callouts, detail and tour; not their names or figures, and no page added or removed): when you fix them, do it in one call with this. When one answer cannot settle it, say so in text and add continueIn aiUi: the user's screen asks the user to come and talk with you in your AI program's own UI (where the user talks with you), and the user still cannot answer until the user goes back to answering or you answer that note again. Answer every note or mark the user asked with in one call (also one you have not read yet), and read the notes with note-read too. Refused when the sheet is not being answered, when a note is not one the user asked you with (or you answered it already, unless you said to go on in your UI), and when you are not the AI that asked.",
  title: "Answer about a question",
  target: ANSWER_SHEET.id,
  args: z.strictObject({ answers: z.array(ConsultAnswerSchema).min(1) }),
  run: (now, args, ctx) => {
    if (now === NO_RECORD) return { declined: "name the answer sheet with on.record" }
    if (!(isAI(ctx.actor) && workroomOfActor(ctx.actor) === now.workroom))
      return { declined: "only the AI that asked can answer" }
    const sheet = answering(now)
    if (!sheet) return { declined: `the sheet is ${now.state}, not answering` }
    let consults: readonly SheetConsult[] = sheet.consults ?? []
    for (const { note, text, continueIn } of args.answers) {
      const at = consults.findIndex(c => c.note === note && OPEN_CONSULT.includes(c.state))
      if (at < 0) return { declined: `the user does not wait for your answer to note ${note}` }
      consults = consults.map((c, i) => (i === at ? replied(c, text, continueIn) : c))
    }
    const left = consults.find(c => c.state === "asking" || c.state === "seen")
    if (left) return { declined: `the user also asked with note ${left.note}: answer it too in the same call` }
    return { next: { ...sheet, consults: [...consults] }, result: {} }
  },
})

export const ANSWER_SHEET_CONSULT_STOP = kit.defineAction({
  id: "answer-sheet-consult-stop",
  aiDescription:
    "Done by the user's screen when the user stops waiting for the AI's answers about the question of answer sheet on.record, or goes back to answering after talking with the AI in the console (only the user): the user can answer it again.",
  title: "Stop asking about a question",
  target: ANSWER_SHEET.id,
  userOnly: true,
  args: z.strictObject({}),
  run: (now, _args, _ctx) => {
    if (now === NO_RECORD) return { declined: "name the answer sheet with on.record" }
    const sheet = answering(now)
    if (!sheet) return { declined: `the sheet is ${now.state}, not answering` }
    if (consultStage(sheet) === NO_CONSULT) return { declined: "the user is not asking the AI about the question" }
    const consults = (sheet.consults ?? []).map(
      (c): SheetConsult =>
        c.state === "talking"
          ? { ...c, state: "answered" }
          : c.state === "asking" || c.state === "seen"
            ? { ...c, state: "stopped" }
            : c,
    )
    return { next: { ...sheet, consults }, result: {} }
  },
})

export { RECEIPT_DIALOG } from "./dialogs"
export { SUBMITTED_SHOWN } from "./submitted"
