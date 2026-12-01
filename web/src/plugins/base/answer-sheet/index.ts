// アンサーシート: クエスチョン（答えの形を書いたページのタイプのバインダ。AI が書く）に、利用者が答えを貯める入れ物。1 回問うごとに 1 件で、サブミットすると問うたワークルームへ答えが届く。
// 開く answer-sheet-open（AI）・答える answer-sheet-answer（利用者）・サブミットかキャンセル answer-sheet-settle（利用者）・
// 取り下げる answer-sheet-withdraw（問うた AI。利用者が答え始める前だけ）。答えている間のクエスチョンは、認可ステップ answering-binder が守る。
// クエスチョンのページは AI だけが書く（利用者は作れず、名前・中身も変えられない。置き場所だけ動かせる）ことは、認可ステップ question-by-ai が守る
import { z } from "zod"
import { isAI, NO_WORKROOM, workroomOfActor } from "../../../core/actor"
import { bindersOf, findBinder, findPage, NO_BINDER, NO_PAGE, pagesIn } from "../../../core/book"
import type { CoreCatalog, IrreversibleTypeDef } from "../../../core/core-catalog"
import type { ActionContext } from "../../../core/def/action"
import type { PermissionCheck, PermissionInput, PermissionQuery } from "../../../core/def/permission"
import type { ItemPage } from "../../../core/placed"
import type { BinderEntry, StageLineup } from "../../../core/schema/book"
import { kit } from "../kit"
import { MAIL, mailAdded, mailNumbered, readsMailSender } from "../mail/subject"
import { WORKROOM } from "../participant"
import { readerIn } from "../participant/activity"
import { workroomIn } from "../participant/workroom"
import { keyRowsIn } from "../utils/key-rows"
import { QUESTION_MAIL, type QuestionMailProps } from "./question-mail"

export { QUESTION_MAIL } from "./question-mail"

declare module "../../../core/catalog" {
  interface PageTypeExtras {
    // 1 ページの答えの形（書いたページのタイプのバインダだけを、クエスチョンにしてアンサーシートを開ける）。schema は答えの値の形、
    // problem は、今のページに合わない答え（消えた選択肢など）か答えの無いことの理由（英語。合えば null）。答えるときとサブミットするときに確かめる。
    // aiAnswer は、サブミットで AI に送る答えの形（選んだ選択肢の id に文を添えるなど、ページを読み直さずに分かる形。無ければ答えのまま）。答えの無いページには呼ばない
    answer?: {
      schema: z.ZodType
      problem?(catalog: CoreCatalog, page: ItemPage, answer: unknown): string | null // 答えていないページには answer に NO_ANSWER を渡す
      aiAnswer?(page: ItemPage, answer: unknown): unknown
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
    book: { type: "text", of: s => s.book },
    state: { type: "text", of: s => s.state },
    workroom: { type: "text", of: s => s.workroom },
  },
  // クエスチョン（バインダ）が完全に消えたら、そのシートも core が同じ書き込みで消す
  boundEntry: "binder",
})

// 一番あとに開いたシートが無いとき（クエスチョンがまだ問われていない）
export const NO_ANSWER_SHEET = "no-answer-sheet"

// クエスチョンのシート sheets のうち、一番あとに開いた物（決着したシートも残すので、問い直すたびに増える。画面はこれを見せる）
export function latestAnswerSheet(sheets: readonly AnswerSheet[]): AnswerSheet | typeof NO_ANSWER_SHEET {
  let latest: AnswerSheet | typeof NO_ANSWER_SHEET = NO_ANSWER_SHEET
  for (const sheet of sheets) if (latest === NO_ANSWER_SHEET || sheet.openedAt >= latest.openedAt) latest = sheet
  return latest
}

// 答えていないページの答え（タイプの answer.problem に渡す）
export const NO_ANSWER: unique symbol = Symbol("no answer")

// ページのタイプが答えの形を書いていれば、その形
const answerOf = (catalog: CoreCatalog, page: ItemPage) => catalog.pageTypes.get(page.type)?.answer

// 答え answer が、ページ page の今の問いに合わない理由（合えば null。答えの形を書いていないタイプのページなら、その旨）
export function answerProblem(catalog: CoreCatalog, page: ItemPage, answer: unknown): string | null {
  const def = answerOf(catalog, page)
  if (!def) return `page ${page.id} takes no answer`
  if (answer !== undefined && !def.schema.safeParse(answer).success)
    return `the answer to page ${page.id} is not in the shape its page type takes`
  return def.problem?.(catalog, page, answer === undefined ? NO_ANSWER : answer) ?? null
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
    "Open an answer sheet on a question, a binder of question pages (a binder whose page type takes answers) in book, for your workroom: the user answers the questions there and submits them, and the answers come to you as a message then (you cannot read the sheet before). The user gets a question mail pointing at the first question page with it (you do not send a mail). While the sheet is open, the question cannot leave its book and you cannot change its pages. To change the questions, withdraw the sheet first (answer-sheet-withdraw, only until the user starts answering): you can withdraw it, change the pages and open a new sheet in one call. Returns the sheet's id. Refused while the binder has a sheet the user has not submitted or cancelled, and when you are not in a workroom.",
  title: "Open an answer sheet",
  target: ANSWER_SHEET.id,
  // 同じバインダのシートの、索引キーだけ（答えている物があれば断る）と、クエスチョン郵便を足すのに読む物（郵便箱の索引キーと、送り手のワークルーム）
  reads: (args, actor) => [
    { subject: ANSWER_SHEET.id, where: [{ key: "binder", eq: args.binder }], keysOnly: true },
    ...readsMailSender(actor),
  ],
  readsBooks: args => [args.book],
  writes: [MAIL.id],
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
    // 同じ書き込みで、クエスチョンの最初のページを指すクエスチョン郵便を足す
    const first = pages[0]
    const binder = findBinder(book, args.binder)
    const from = workroomName(ctx, room)
    if (!first || binder === NO_BINDER || !from) return null
    const mail = mailAdded(mailNumbered(ctx), {
      mail: QUESTION_MAIL.id,
      from,
      sentAt: ctx.now,
      to: { book: args.book, page: first.id },
      props: { sheet: id, title: binder.title } satisfies QuestionMailProps,
    })
    if (!mail) return null
    return {
      next,
      others: [
        { subject: MAIL.id, id: mail.next.id, record: mail.next },
        ...mail.others.map(m => ({ subject: MAIL.id, ...m })),
      ],
      result: { sheet: id },
      aiEditTickets: [{ book: args.book, key: id, outcome: "open" as const }, ...mail.aiEditTickets],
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
  // フォローステップが応じた変わり（チケットやワークルームが消えてワーカーブックを消す）も、答えているクエスチョンを無くすならきっかけのアクションごと止める
  followed: true,
  keeps: keepsAnswering,
})

// タイプ type が答えの形を書いているか（そのタイプのページは AI だけが書く）
const takesAnswers = (catalog: CoreCatalog, type: string | undefined): boolean =>
  type !== undefined && catalog.pageTypes.get(type)?.answer !== undefined

// ページを 1 枚消すアクション（バインダの中のページも名指せる物）
const REMOVES_ONE: ReadonlySet<string> = new Set([kit.name("page-remove"), kit.name("entry-remove")])

// 行う前: 利用者が、答えの形を書いたタイプのページを作る・中身を変える・名前を変える・1 枚だけ消すか（置き場所を変える・バインダごと消すなら止めない）

function deniesUserQuestion(q: PermissionQuery, input: PermissionInput): boolean {
  if (q.kind === "record" || isAI(q.actor)) return false
  if (q.kind === "place")
    return q.entry.kind === "page" && "made" in q.entry && takesAnswers(input.catalog, q.entry.pageType)
  // アノテーション（付箋など）は、クエスチョンのページにも付けられる
  if (q.kind === "page")
    return q.action.target !== "annotations" && takesAnswers(input.catalog, q.page.type) && q.where?.entry !== "place"
  const where = q.where
  if (!where) return false
  if (where.creates !== undefined && takesAnswers(input.catalog, where.creates)) return true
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

// 行った後: 利用者が、答えの形を書いたタイプのページの名前・中身を変えて（ほかの所から動かしてきた物も）いないか、そのページをバインダから 1 枚だけ消していないか、
// そのタイプのバインダの名前を変えていないか
function keepsUserQuestion(c: PermissionCheck, input: PermissionInput): boolean {
  if (c.kind === "record" || c.kind === "place" || isAI(c.actor)) return true
  const rewritten = (p: { change: string; fields: readonly string[]; items: readonly string[] }) =>
    (p.change === "changed" || p.change === "movedIn") && (p.fields.length > 0 || p.items.length > 0)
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
  title: "Only an AI writes a question",
  aiDescription:
    "pages whose page type takes answers (question pages) are written only by an AI: the user cannot make them, change their names and contents, or remove one of them by itself (only the whole question), only move them",
  denies: deniesUserQuestion,
  keeps: keepsUserQuestion,
})
