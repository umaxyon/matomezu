// アンサーシートを開く・取り下げる（問うた AI の側）: answer-sheet-open と answer-sheet-withdraw。開くと、同じ書き込みでクエスチョン郵便が利用者に届く
import { z } from "zod"
import { type Actor, NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import { findBinder, NO_BINDER } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ActionContext, AnyRecordRead, RecordRead } from "../../../core/def/action"
import { bookOf } from "../../../core/folders-books"
import { idInText } from "../../../core/id-in-text"
import { idRef } from "../../../core/id-ref"
import { NO_RECORD } from "../../../core/records"
import type { Book } from "../../../core/schema/book"
import { kit } from "../kit"
import type { Mail } from "../mail/mail"
import { MAIL, MAIL_SENDER_SUBJECTS, mailAdded, mailNumbered, type NewMail, readsMailSender } from "../mail/subject"
import { workRecordNameOf, workRecordNameReadsOf, workRecordTitleOf } from "../participant/activity"
import { workroomIn } from "../participant/workroom"
import { indexKeyRowsIn } from "../utils/index-key-rows"
import { readerIn } from "../utils/record-readers"
import { questionPages } from "./question"
import { QUESTION_MAIL, type QuestionMailProps } from "./question-mail"
import { ANSWER_SHEET, type AnswerSheet, answering } from "./sheet"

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
  args: z.strictObject({ book: idRef(z.string().min(1)), binder: idRef(z.string().min(1)) }),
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
export const answerSheetOpenReads = (binder: string, actor: Actor, catalog: CoreCatalog): readonly RecordRead[] =>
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
export function answerSheetOpenedBy(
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
  const read = readerIn(ctx)
  const asker = workroomIn(read, room)
  const from = asker === NO_RECORD ? undefined : asker.name
  if (!first) return { declined: `the binder ${idInText(binderId)} has no question pages` }
  if (!from) return { declined: `your workroom ${idInText(room)} is not there` }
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
