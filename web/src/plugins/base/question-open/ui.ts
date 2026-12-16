// サブミットした問いの開き方: 作業のレコードの種類の持ち主が、その作業で問うた問い（アンサー控え）をどう開くかを名乗る（スロット question-openers に置く）。
// クエスチョン郵便のサブミットしたあとのボタンと、クエスチョンの「前回の回答」が引く（AskedOpener）。名乗っていない種類の作業の問いと、作業の無いワーカーブックの問いをどう見せるかは、引く側が決める
import { defineWidget } from "../../../ui/layout"
import { type PlaceInSlot, placeIn } from "../utils/place-in"
import type { QuestionOpener } from "./AskedOpener"
import { QUESTION_OPENERS } from "./slots"

export { AskedOpener, type AskedPlace, type AskedRef, type QuestionOpener } from "./AskedOpener"
export { QUESTION_OPENERS } from "./slots"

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
