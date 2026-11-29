// フッタフレームに出す、選んでいる物の詳しい所（スロット footer-frames に置く。プロジェクトと郵便箱の画面が名指す）: ワークルーム・ビジターは WorkroomView が描き、
// ほかの種類はスロット picked-detail のその種類の物が描く。選んでいる物は画面の場所に入るプラグイン状態 PICKED
import { NO_RECORD, NO_STATE } from "../../plugin-api"
import { NO_KIND, NO_KIND_VIEW, useKindView, usePluginState, useRecord } from "../../plugin-api/ui"
import { useVisitorRows, useWorkroomRows } from "../base/ui"
import { PARTICIPANT_KIND, PICKED, type Picked, WORKROOM_KIND } from "./control-center"
import { kit } from "./kit"
import { pickedRow } from "./rows"
import { PICKED_DETAIL } from "./slots"
import { WorkroomView } from "./WorkroomView"

export function WorkroomFooter() {
  const chosen = usePluginState(kit, PICKED)
  const rows = useWorkroomRows()
  const visitors = useVisitorRows()
  const pickedOf = (kind: string) => (chosen !== NO_STATE && chosen.kind === kind ? chosen.id : NO_STATE)
  const picked = pickedRow(rows, pickedOf(WORKROOM_KIND))
  const visitor = visitors.find(v => v.participant.id === pickedOf(PARTICIPANT_KIND))
  const detail = useOtherPicked(chosen)
  return <WorkroomView row={picked} visitor={visitor} detail={detail} />
}

// ワークルーム・ビジターのほかの種類を選んでいれば、その物。そのレコードが在り、その種類を名乗るウィジェットがスロット picked-detail に在るときだけ（無ければ選んでいないのと同じ）
function useOtherPicked(chosen: Picked | typeof NO_STATE): Picked | undefined {
  const other =
    chosen !== NO_STATE && chosen.kind !== WORKROOM_KIND && chosen.kind !== PARTICIPANT_KIND ? chosen : undefined
  // 種類が無いときも、フックを同じ順で呼ぶため、在る種類（ワークルーム）を空の id で問う
  const record = useRecord((other?.kind ?? WORKROOM_KIND) as Parameters<typeof useRecord>[0], other?.id ?? "")
  const view = useKindView(PICKED_DETAIL, other ? other.kind : NO_KIND)
  return other && record !== NO_RECORD && view !== NO_KIND_VIEW ? other : undefined
}
