// フッタフレームに出す、選んでいる物の詳しい所（スロット footer-frames に置く。プロジェクト・書庫・郵便箱の画面が名指す）: ワークルームは WorkroomView が描き、
// ほかの種類はスロット picked-detail のその種類の物が描く。選んでいる物は画面の場所に入るプラグイン状態 PICKED
import { NO_RECORD, NO_STATE } from "../../../plugin-api"
import { NO_KIND_VIEW, useKindView, usePluginState, useRecord } from "../../../plugin-api/ui"
import { useWorkroomRows } from "../../base/ui"
import { PICKED, type Picked, WORKROOM_SUBJECT } from "../control-center"
import { kit } from "../kit"
import { pickedRow } from "../participants/rows"
import { PICKED_DETAIL } from "../slots"
import { WorkroomView } from "./WorkroomView"

export function WorkroomFooter() {
  const chosen = usePluginState(kit, PICKED)
  const rows = useWorkroomRows()
  const pickedOf = (kind: string) => (chosen !== NO_STATE && chosen.kind === kind ? chosen.id : NO_STATE)
  const picked = pickedRow(rows, pickedOf(WORKROOM_SUBJECT))
  // ワークルームのほかの種類を選んでいれば、その物を確かめて渡す
  if (chosen === NO_STATE || chosen.kind === WORKROOM_SUBJECT) return <WorkroomView row={picked} detail={undefined} />
  return <OtherPicked row={picked} other={chosen} />
}

// ワークルームのほかの種類 other を選んでいるとき: そのレコードが在り、その種類を名乗るウィジェットがスロット picked-detail に在るときだけ、それを描かせる（無ければ選んでいないのと同じ）
function OtherPicked({ row, other }: { row: ReturnType<typeof pickedRow>; other: Picked }) {
  const record = useRecord(other.kind as Parameters<typeof useRecord>[0], other.id)
  const view = useKindView(PICKED_DETAIL, other.kind)
  return <WorkroomView row={row} detail={record !== NO_RECORD && view !== NO_KIND_VIEW ? other : undefined} />
}
