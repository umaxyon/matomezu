// アンサーシートの対象の定義（レコードの形）。開く・取り下げるは open.ts、答えるは answer.ts、サブミットとキャンセルは settle.ts、相談は consult.ts、認可ステップは permission.ts
import { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import { fail } from "../../../core/errors"
import { idInText } from "../../../core/id-in-text"
import type { RecordReader } from "../../../core/record-source"
import { NO_RECORD } from "../../../core/records"
import { kit } from "../kit"
import { WORKROOM } from "../participant"

// 答えている・キャンセルした・取り下げた（サブミットすると消え、アンサー控えになる）
const STATES = ["answering", "cancelled", "withdrawn"] as const

// 相談 1 つ: 利用者が、答えている途中のクエスチョンのページ page に付けた、問うたワークルーム宛ての伝言かマークの id（note）と、送った時の文と画像の写し（マークの文は空）。
// asking は AI がまだ読んでいない、seen は読んで答えを待つ、answered は答えた、talking は答えたがコンソールで話している（利用者が答えに戻るか、AI が同じ伝言・マークにまた答えるまで。送り直した新しい相談に答えたときも）、
// stopped は利用者が答えを待たずに頼むのをやめた。replies は AI の答え（古い順。continueIn は、続きをそこで話すと添えたこと）
const ReplySchema = z.strictObject({ text: z.string().min(1), continueIn: z.literal("aiUi").optional() })
const ConsultSchema = z.strictObject({
  page: z.string().min(1),
  note: z.string().min(1),
  text: z.string(),
  images: z.array(z.string()).min(1).optional(),
  state: z.enum(["asking", "seen", "answered", "talking", "stopped"]),
  replies: z.array(ReplySchema).min(1).optional(),
})
export type SheetConsult = z.output<typeof ConsultSchema>
export type SheetReply = z.output<typeof ReplySchema>

const AnswerSheetSchema = z.strictObject({
  id: z.string().min(1),
  book: z.string().min(1), // クエスチョンが入っているブック
  binder: z.string().min(1), // クエスチョン
  // クエスチョンのページのタイプ（開いた時のバインダの pageType。開いている間はクエスチョンのタイプが変わらないので、開いた時の事実として持つ。答えの指すアセットを、そのタイプの answer.assetsOf で数える）
  pageType: z.string().min(1),
  workroom: z.string().min(1), // 問うたワークルームの id（サブミットするときに、今の名前で送る）
  state: z.enum(STATES),
  // 取り込みの確認を開いた時点の、承認を表す選択肢。自由記入や後から足した選択肢は承認にならない
  delivery: z.strictObject({ page: z.string().min(1), choice: z.string().min(1) }).optional(),
  answers: z.record(z.string(), z.unknown()), // ページの id → 答え
  // 利用者が問うた AI にした相談（古い順。consult.ts）。答えを待つ相談かコンソールで話している相談がある間は、利用者は答えられず、問うた AI だけがクエスチョンの中身を直せる（consultStage）
  consults: z.array(ConsultSchema).min(1).optional(),
  openedAt: z.string(),
  settledAt: z.string().optional(),
})
export type AnswerSheet = z.output<typeof AnswerSheetSchema>

// ページのタイプ pageType の答え answer が指すアセット（タイプが assetsOf を書いていなければ無し。機能台帳に無いタイプは数えられないので投げる）
export function answerAssets(catalog: CoreCatalog, pageType: string, answer: unknown): readonly string[] {
  const def = catalog.pageTypes.get(pageType) ?? fail("E101", { id: pageType })
  return def.answer?.assetsOf ? def.answer.assetsOf(answer) : []
}

// シート sheet が、利用者の答えを待っているか（答えている途中か）
export const sheetAwaits = (sheet: Pick<AnswerSheet, "state">): boolean => sheet.state === "answering"

// 利用者が答えている途中のシート（閉じた物は変えない）
export const answering = (now: AnswerSheet | typeof NO_RECORD): AnswerSheet | undefined =>
  now !== NO_RECORD && sheetAwaits(now) ? now : undefined

// 相談の段に無いこと（答えを待つ相談も、AI の UI で話している相談も無い）
export const NO_CONSULT = "none"
// シートの相談の段: AI がまだ読んでいない相談がある（asked）、読んで答えを待つ相談がある（seen）、答えたが AI の UI で話している（talking）、どれも無い（NO_CONSULT）
export type ConsultStage = "asked" | "seen" | "talking" | typeof NO_CONSULT
export function consultStage(sheet: Pick<AnswerSheet, "consults">): ConsultStage {
  const states = (sheet.consults ?? []).map(c => c.state)
  if (states.includes("asking")) return "asked"
  if (states.includes("seen")) return "seen"
  if (states.includes("talking")) return "talking"
  return NO_CONSULT
}

// シート sheet に、利用者が答えを書け、サブミットできるか（答えている途中で、問うた AI への相談の段に無い）
export const sheetTakesAnswers = (sheet: Pick<AnswerSheet, "state" | "consults">): boolean =>
  sheetAwaits(sheet) && consultStage(sheet) === NO_CONSULT

// 問うた AI に相談している間に、答える・サブミットするのを断る文
export const CONSULTING = `the user is asking the AI that asked about the question: the user cannot answer or submit it until that AI answers (${kit.name("answer-sheet-consult-answer")}) or the user stops asking`

// 利用者が相談しているシートの行に足す文（相談の段ごと）
const CONSULT_TEXT: Record<Exclude<ConsultStage, typeof NO_CONSULT>, string> = {
  asked: ` (the user asks you about it with notes or marks to you on its pages: read them and answer with ${kit.name("answer-sheet-consult-answer")})`,
  seen: ` (you read the user's notes or marks on its pages: answer them with ${kit.name("answer-sheet-consult-answer")})`,
  talking: " (you said you would go on talking with the user in your UI about it)",
}

const stageText = (sheet: AnswerSheet): string => {
  const stage = consultStage(sheet)
  return stage === NO_CONSULT ? "" : CONSULT_TEXT[stage]
}

// 参加した AI に添える、ワークルーム workroom が開いて答えを待つシートの文（読み口 read から。無ければ undefined）
function awaitingSheetsText(workroom: string, read: RecordReader): string | undefined {
  const lines = read.find(kit.name("answer-sheet"), [{ key: "workroom", eq: workroom }]).flatMap(r => {
    const sheet = AnswerSheetSchema.safeParse(r).data
    return sheet && sheetAwaits(sheet)
      ? [
          `- sheet ${idInText(sheet.id)}: question binder ${idInText(sheet.binder)} in book ${idInText(sheet.book)}${stageText(sheet)}`,
        ]
      : []
  })
  return lines.length > 0
    ? `Answer sheets your workroom opened that the user has not answered yet (the answers come to you as a message when the user submits them):\n${lines.join("\n")}`
    : undefined
}

export const ANSWER_SHEET = kit.defineSubject({
  id: "answer-sheet",
  title: "Answer sheet",
  aiDescription: `The user's answers to a question (a binder of question pages) while the user answers it, one for each time it is asked (open one with ${kit.name("answer-sheet-open")}). You cannot read it: the answers come to you as a message when the user submits them (the sheet and its question then go, and the answers stay in an answer receipt with the same id, which you can read with read_records), and a message tells you when the user cancels it.`,
  record: AnswerSheetSchema,
  // ほかのプラグインのアクションも、入口の関数 answerSheetOpened でシートを開ける（同じ書き込みでクエスチョンを作って開くアクション。絞るのは認可ステップ sheet-opened-by-asker）
  writableBy: "any",
  // 問うたワークルーム（サブミットするときに今の名前を引く）
  refers: s => [{ subject: WORKROOM.id, id: s.workroom }],
  keys: {
    binder: { type: "text", of: s => s.binder },
    book: { type: "text", of: s => s.book },
    state: { type: "text", of: s => s.state },
    workroom: { type: "text", of: s => s.workroom },
  },
  // ビジターの窓にも渡す（問いのページで、サブミットした答えを読むだけで見せる）
  shownToVisitors: true,
  // クエスチョン（バインダ）が完全に消えたら、そのシートも core が同じ書き込みで消す
  boundEntry: "binder",
  // 答えと相談の写しが指すアセット（答えている途中に添えた画像・伝言が消えた後も並べる相談の画像も、起動したときの掃除で消さない）
  assetsOf: (record, catalog) => {
    const sheet = AnswerSheetSchema.parse(record)
    return [
      ...Object.values(sheet.answers).flatMap(a => answerAssets(catalog, sheet.pageType, a)),
      ...(sheet.consults ?? []).flatMap(c => c.images ?? []),
    ]
  },
  // 参加した AI に、そのワークルームが開いて答えを待つシートを添える（出直した AI が、取り消された問いや答えを待つ問いを見分けるのに）
  aiJoinedWorkroomReads: [kit.name("answer-sheet")],
  aiJoinedWorkroom: awaitingSheetsText,
})
