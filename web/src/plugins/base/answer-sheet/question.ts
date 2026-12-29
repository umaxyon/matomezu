// クエスチョンのページの側: ページのタイプが書く答えの形と、答えが今の問いに合うかの確かめと、ブックの中のクエスチョンのページ
import type { z } from "zod"
import { findBinder, NO_BINDER, pagesIn } from "../../../core/book"
import type { CoreCatalog, IrreversibleTypeDef } from "../../../core/core-catalog"
import type { Migrations } from "../../../core/def/migrate"
import { idInText } from "../../../core/id-in-text"
import type { ItemPage } from "../../../core/placed"
import type { StageLineup } from "../../../core/schema/book"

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
export function answerProblem(catalog: CoreCatalog, page: ItemPage, answer: unknown): string | typeof NO_PROBLEM {
  const def = answerOf(catalog, page)
  if (!def) return `page ${idInText(page.id)} takes no answer`
  if (answer !== undefined && !def.schema.safeParse(answer).success)
    return `the answer to page ${idInText(page.id)} is not in the shape its page type takes`
  return def.problem?.(catalog, page, answer === undefined ? NO_ANSWER : answer) ?? NO_PROBLEM
}

// ブック book の中の、クエスチョン binder のページ（そのバインダが無いか、答えの形を書いたタイプのバインダでなければ理由）
export function questionPages(catalog: CoreCatalog, book: StageLineup, binder: string): readonly ItemPage[] | string {
  const found = findBinder(book, binder)
  if (found === NO_BINDER) return `there is no binder ${idInText(binder)} in book ${idInText(book.id)}`
  if (!catalog.pageTypes.get(found.pageType)?.answer) return `the pages of binder ${idInText(binder)} take no answers`
  return pagesIn(book, binder)
}

// ページ page の答え answer を、AI に送る形にした物（タイプが aiAnswer を書いていなければ答えのまま）
export const aiAnswerOf = (catalog: CoreCatalog, page: ItemPage, answer: unknown): unknown => {
  const def = answerOf(catalog, page)
  return def?.aiAnswer ? def.aiAnswer(page, answer) : answer
}
