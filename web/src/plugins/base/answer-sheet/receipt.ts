// アンサー控えの対象の定義（レコードの形）: サブミットすると、同じ書き込みでアンサーシートとクエスチョンが消え、同じ id でできる。問うたワークルームへ送った答えと、
// クエスチョンの各ページの写しを残し、作ったあとはアクションで変えない（写しは、中の物の定義の版が上がると土台が移し替えて書き直す。pageCopies）。サブミットしたクエスチョンを画面が見せるのは、この写しから（クエスチョンはもう無い）。
// アンサーシートは途中の答えを持つので AI に見せず、サブミットした答えはこちらで見せる（出直した AI が読み直す）
import { z } from "zod"
import { findBinder, NO_BINDER, pagesIn } from "../../../core/book"
import type { CoreCatalog } from "../../../core/core-catalog"
import { fail } from "../../../core/errors"
import type { RowOfKind } from "../../../core/held-records"
import { idInText } from "../../../core/id-in-text"
import type { ItemPage } from "../../../core/placed"
import type { RecordReader } from "../../../core/record-source"
import type { StageLineup } from "../../../core/schema/book"
import { PageSchema } from "../../../core/schema/page"
import { NO_BOOK } from "../../../store/commands/def"
import { pageShownToAi } from "../ai-look"
import { kit } from "../kit"
import { WORKROOM } from "../participant"
import { type AnswerSheet, answerAssets } from "./sheet"

// AI に送った答えの 1 つ: クエスチョンのページと、サブミットの時の名前と、答え（タイプの aiAnswer を通した形。答えていないページには無い）
const SentAnswerSchema = z.strictObject({
  page: z.string().min(1),
  title: z.string(),
  answer: z.unknown().optional(),
  images: z.array(z.string().min(1)).optional(), // 答えが指す画像（アセットの id。タイプの answer.assetsOf が答える。無ければ省く）
})
export type SentAnswer = z.output<typeof SentAnswerSchema>

const AnswerReceiptSchema = z.strictObject({
  id: z.string().min(1), // サブミットしたアンサーシートの id
  book: z.string().min(1), // クエスチョンが入っていたブック（ワーカーブック）
  title: z.string(), // サブミットの時のクエスチョンの名前
  workroom: z.string().min(1), // 問うたワークルームの id
  answers: z.record(z.string(), z.unknown()), // ページの id → 答え（画面が見せる、答えたままの形）
  sent: z.array(SentAnswerSchema), // 問うたワークルームへ送った答え（ページの順）
  // サブミットの時のクエスチョンの各ページの写し（ページの順。タイプのフィールドとアイテムも、そのまま持つ）
  pages: z.array(PageSchema.loose()),
  openedAt: z.string(), // アンサーシートを開いた時点
  submittedAt: z.string(),
})
export type AnswerReceipt = z.output<typeof AnswerReceiptSchema>

// 写し before を copies に移し替えた控えの答え answers: 移し替えたページの答えを、そのページのタイプの答えの migrate で、写しの元の版から今の版へ順に当てた物
function answersMoved(
  catalog: CoreCatalog,
  before: readonly Readonly<Record<string, unknown>>[],
  copies: readonly unknown[],
  answers: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  const out = { ...answers }
  before.forEach((page, i) => {
    if (copies[i] === page || typeof page.id !== "string" || !(page.id in out)) return
    const type = typeof page.type === "string" ? catalog.pageTypes.get(page.type) : undefined
    const steps = type?.answer?.migrate
    if (!type || !steps) return
    const written = (page.defVersions as Readonly<Record<string, number>> | undefined)?.[type.id] ?? 1
    for (let v = written; v < (type.version ?? 1); v++) {
      const step = steps[v]
      if (step) out[page.id] = step(out[page.id])
    }
  })
  return out
}

// 控え receipt が写したクエスチョンのページ（画面がタイプのビューで描く形）
const receiptPages = (receipt: AnswerReceipt): readonly ItemPage[] => receipt.pages as readonly ItemPage[]

// 参加した AI に添える件数
const RECEIPTS_SHOWN = 3

// 参加した AI に添える、ワークルーム workroom がサブミットを受けたアンサー控えの文（新しい順に RECEIPTS_SHOWN 件と、残りの件数。読み口 read から。無ければ undefined）
function recentReceiptsText(workroom: string, read: RecordReader): string | undefined {
  const receipts = read
    .find(kit.name("answer-receipt"), [{ key: "workroom", eq: workroom }])
    .flatMap(r => AnswerReceiptSchema.safeParse(r).data ?? [])
    .sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : a.submittedAt > b.submittedAt ? -1 : 0))
  if (receipts.length === 0) return undefined
  const lines = receipts
    .slice(0, RECEIPTS_SHOWN)
    .map(r => `- ${idInText(r.id)}: "${r.title}", submitted ${r.submittedAt}`)
  const rest = receipts.length - RECEIPTS_SHOWN
  return (
    `Answers the user submitted to your workroom lately, newest first (read one with read_records, kind ${kit.name("answer-receipt")} and its id, to see the answers again):\n${lines.join("\n")}` +
    (rest > 0 ? `\n(${rest} older)` : "")
  )
}

export const ANSWER_RECEIPT = kit.defineSubject({
  id: "answer-receipt",
  title: "Answer receipt",
  aiDescription:
    "The answers the user submitted on an answer sheet, as they were sent to the workroom that asked (sent: one for each question page in order, with the page's title then, and images: the ids of the images the user added to the answer, to see with read_image), kept with the sheet's id, with a copy of the question's pages (pages, shown as read_page shows a page; the question itself goes from its book when submitted). No action changes it (only the copied pages are moved to the current versions of the plugins). Read it to see answers again, such as when you did not keep the message they came in.",
  record: AnswerReceiptSchema,
  // 問いの写しと答えは、控えを開いたときだけ要る
  heldLater: { fields: ["pages", "sent", "answers"] },
  // 写しを移し替えたページの答えも、そのページのタイプの答えの migrate で今の版の形にする（sent は送った時の物なので直さない）
  pageCopies: {
    of: r => r.pages,
    with: ({ pages, answers, ...rest }, copies, catalog) => ({
      pages: copies as AnswerReceipt["pages"],
      answers: answersMoved(catalog, pages, copies, answers),
      ...rest,
    }),
  },
  // 問うたワークルーム
  refers: r => [{ subject: WORKROOM.id, id: r.workroom }],
  keys: {
    book: { type: "text", of: r => r.book },
    workroom: { type: "text", of: r => r.workroom },
    submittedAt: { type: "text", of: r => r.submittedAt },
  },
  aiBrief: r => `"${r.title}" submitted ${r.submittedAt}`,
  // 写したページは、read_page と同じ形で見せる（背景のタイプのページの背景は名前だけ）
  aiFull: ({ pages, ...rest }, ctx) => ({ pages: pages.map(p => pageShownToAi(ctx.catalog, p)), ...rest }),
  aiList: { order: { key: "submittedAt", dir: "desc" }, limit: 20 },
  // ビジターの窓にも渡す（チケットスクリーンと控えのダイアログで、サブミットした答えを、写した問いと一緒に読むだけで見せる）
  shownToVisitors: true,
  // ワーカーブックが完全に消えたら、その控えも core が同じ書き込みで消す
  boundEntry: "book",
  // 写したページと答えが指すアセット（ページのタイプが答える。機能台帳に無いタイプのページは数えられないので投げる）
  assetsOf: (record, catalog) => {
    const receipt = AnswerReceiptSchema.parse(record)
    return receipt.pages.flatMap(page => {
      const def = catalog.pageTypes.get(page.type) ?? fail("E101", { id: page.type })
      return [
        ...(def.assetsOf ? def.assetsOf(page) : []),
        ...(page.id in receipt.answers ? answerAssets(catalog, page.type, receipt.answers[page.id]) : []),
      ]
    })
  },
  aiJoinedWorkroomReads: [kit.name("answer-receipt")],
  aiJoinedWorkroom: recentReceiptsText,
})

// 窓に在るアンサー控えの行（後読みフィールドが無い）
export type AnswerReceiptRow = RowOfKind<typeof ANSWER_RECEIPT>

// 問うた 1 回の、画面が見せる物: 答えている途中かキャンセル・取り下げのアンサーシートか、サブミットしたアンサー控え
// （控えは、後読みフィールドの無い行。問いの写しと答えは、ウィジェット ReceiptAnswers が読む）
export type SheetOrReceipt = AnswerSheet | AnswerReceiptRow

// 問うた 1 回の様子（答えている・サブミットした・キャンセルした・取り下げた）
export type AskedState = AnswerSheet["state"] | "submitted"

// x がアンサー控えか
export const isAnswerReceipt = (x: SheetOrReceipt): x is AnswerReceiptRow => !("state" in x)

// x の様子
export const askedStateOf = (x: SheetOrReceipt): AskedState => (isAnswerReceipt(x) ? "submitted" : x.state)

// 一番あとに開いた物が無いとき（クエスチョンがまだ問われていない）
export const NO_ANSWER_SHEET = "no-answer-sheet"

// クエスチョンのシート sheets のうち、一番あとに開いた物（決着した物も残すので、問い直すたびに増える。問いのページはこれを見せる）
export function latestSheet(sheets: readonly AnswerSheet[]): AnswerSheet | typeof NO_ANSWER_SHEET {
  let latest: AnswerSheet | typeof NO_ANSWER_SHEET = NO_ANSWER_SHEET
  for (const x of sheets) if (latest === NO_ANSWER_SHEET || x.openedAt >= latest.openedAt) latest = x
  return latest
}

// サブミットした物が無いとき
export const NO_ANSWER_RECEIPT = "no-answer-receipt"

// アンサー控え receipts のうち、一番あとにサブミットした物
export function latestReceipt(receipts: readonly AnswerReceiptRow[]): AnswerReceiptRow | typeof NO_ANSWER_RECEIPT {
  let latest: AnswerReceiptRow | typeof NO_ANSWER_RECEIPT = NO_ANSWER_RECEIPT
  for (const x of receipts) if (latest === NO_ANSWER_RECEIPT || x.submittedAt >= latest.submittedAt) latest = x
  return latest
}

// 問うた 1 回の問いのページが無いとき（シートのクエスチョンが無いか、ブックの中身を持っていない）
export const NO_ASKED_PAGES: readonly ItemPage[] = []

// 問うた 1 回 asked の、画面が見せる問いのページ: 控えならサブミットの時の写し、シートならブック book（中身を持っていなければ NO_BOOK）の中のクエスチョンの今のページ
export function askedPages(
  asked: AnswerSheet | AnswerReceipt,
  book: StageLineup | typeof NO_BOOK,
): readonly ItemPage[] {
  if (!("state" in asked)) return receiptPages(asked)
  if (book === NO_BOOK || findBinder(book, asked.binder) === NO_BINDER) return NO_ASKED_PAGES
  return pagesIn(book, asked.binder)
}
