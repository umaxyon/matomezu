// サブミットした問いの開き方: 作業のレコードの種類の持ち主が、その作業で問うた問い（アンサー控え）をどう開くかを名乗る（スロット question-openers に置く）。
// クエスチョン郵便の、サブミットしたあとのボタンが引く。名乗っていない種類の作業の問いと、作業の無いワーカーブックの問いは、控えのダイアログで見る
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import type { RecordOpened } from "../record-open/ui"
import { type PlaceInSlot, placeIn } from "../utils/place-in"

// 種類ごとの、サブミットした問いの開き方を置くスロット（何も描かない。窓の根が開ける）
export const QUESTION_OPENERS = kit.name("question-openers")

// 開く問い: 問うた作業のレコード（種類 kind と id）と、サブミットしたアンサーシート（控え）の id
export interface AskedRef {
  work: { kind: string; id: string }
  sheet: string
}

// 開き方: 問いを開く関数を返すフック。開いたら "opened" を、開き方を利用者に選ばせるなら選ぶ物の並びを返す（引いた側が、押した所の下に吹き出しで出す）
export interface QuestionOpener {
  useOpen: () => (ref: AskedRef) => RecordOpened
}

// 作業のレコードの種類 kind（種類の本当の id）の、サブミットした問いの開き方（スロット question-openers に置く）。kind の持ち主のプラグインだけが名乗れる（違えば台帳アセンブルで E312 の error）。
// 同じ種類に持ち主が 2 つ書いたときは、並びの先の物を使う
export const defineQuestionOpener = <const Id extends string>(def: {
  id: Id
  kind: string
  place?: PlaceInSlot
  useOpen: QuestionOpener["useOpen"]
}) =>
  defineWidget({
    id: def.id,
    slots: [QUESTION_OPENERS],
    ...(def.place ? { place: placeIn(QUESTION_OPENERS, def.place) } : {}),
    forKind: def.kind,
    questionOpener: { useOpen: def.useOpen },
    view: () => null,
  })

// 置いた開き方のうち、種類 kind を forKind に持つ最初の物（並びの先）
export function questionOpenerOf(
  placed: readonly string[],
  widgets: ReadonlyMap<string, { forKind?: string; questionOpener?: QuestionOpener }>,
  kind: string,
): QuestionOpener | undefined {
  for (const id of placed) {
    const w = widgets.get(id)
    if (w?.forKind === kind && w.questionOpener) return w.questionOpener
  }
  return undefined
}

// クエスチョン郵便のサブミットしたあとのボタン: 控えがまだ無ければ出さない（答えている間は、郵便の行き先のボタンで問いを開く）。
// 問うた作業の種類が開き方を名乗っていれば、その作業へ。ほかは控えのダイアログ
export type QuestionMailWay = "none" | "work" | "receipt"
export const questionMailWay = (receipt: boolean, opener: boolean): QuestionMailWay =>
  !receipt ? "none" : opener ? "work" : "receipt"
