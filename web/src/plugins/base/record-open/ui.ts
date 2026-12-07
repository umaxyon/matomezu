// レコードの開き方: 種類の持ち主が、その種類のレコードをどう開くかを名乗る（スロット record-openers に置く）。横断検索の当たりと、作業のレコードへのリンクと、郵便の行き先のボタンが引く
import { problem } from "../../../core/errors"
import { defineWidget } from "../../../ui/layout"
import type { UiCatalogCheckDef } from "../../../ui/plugin"
import { type PlaceInSlot, placeIn } from "../utils/place-in"
import type { RecordOpener } from "./hooks"
import { RECORD_OPENERS } from "./slots"

// 種類 kind（種類の本当の id）のレコードの開き方（スロット record-openers に置く）。kind の持ち主のプラグインだけが名乗れる（違えば台帳アセンブルで E312 の error）。同じ種類に持ち主が 2 つ書いたときは、並びの先の物を使う。
// useOpen は、レコードを開く関数を返すフック。開いたら "opened" を、開き方を利用者に選ばせるなら選ぶ物の並びを返す（引いた側が、押した所の下に吹き出しで出す）。
// useLabel は、レコードの名前を画面の持つ物から作る関数を返すフック（返さなければ、引いた側の持つ名前）。開き方を名乗っていない種類のレコードは、開けない
export const defineRecordOpener = <const Id extends string>(def: {
  id: Id
  kind: string
  place?: PlaceInSlot
  useOpen: RecordOpener["useOpen"]
  useLabel?: RecordOpener["useLabel"]
}) =>
  defineWidget({
    id: def.id,
    slots: [RECORD_OPENERS],
    ...(def.place ? { place: placeIn(RECORD_OPENERS, def.place) } : {}),
    forKind: def.kind,
    recordOpener: { useOpen: def.useOpen, ...(def.useLabel ? { useLabel: def.useLabel } : {}) },
    view: () => null,
  })

// 見た目の台帳アセンブルのときの確かめ: スクリーンが見せるレコード（showsRecord）の種類は、レコードの開き方も名乗る（無ければ E139）。
// 郵便の行き先（レコード）は、送るときに showsRecord の種類かを確かめ、開くときはレコードの開き方で開くので、開き方の無い種類は送れても開けない。
// 確かめるのは開き方のウィジェットが在るかまで（UI マッピングに置くかは、置く側が決める。置かれていなければ行き先のボタンを出さない）
export const RECORD_OPENER_CHECK: UiCatalogCheckDef = (plugins, ui) => {
  const opened = new Set(
    [...ui.widgets.values()].flatMap(w => (w.forKind !== undefined && w.recordOpener ? [w.forKind] : [])),
  )
  return plugins.flatMap(p =>
    (p.screens ?? []).flatMap(s =>
      s.showsRecord === undefined || opened.has(s.showsRecord.kind)
        ? []
        : [problem("E139", { id: s.id, kind: s.showsRecord.kind })],
    ),
  )
}

export {
  NO_RECORD_PARENT,
  type RecordOpened,
  type RecordOpener,
  type RecordRef,
  useRecordOpener,
} from "./hooks"
export { openerOf } from "./openers"
export { RecordOpenButton } from "./RecordOpenButton"
export { RECORD_OPENERS } from "./slots"
export { useBookWork, WorkRecordLink } from "./WorkRecordLink"
export { WORK_RECORD_STUB } from "./WorkRecordStub"
