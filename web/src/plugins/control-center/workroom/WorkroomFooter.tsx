// フッタフレームに出す、選んでいる物の詳しい所（スロット footer-frames に置く。プロジェクト・書庫・郵便箱の画面が名指す）: ワークルームは WorkroomView が描き、
// ほかの種類はスロット picked-detail のその種類の物が描く。選んでいる物は画面の場所に入るプラグイン状態 PICKED
import { useCallback, useContext } from "react"
import { NO_RECORD, NO_STATE } from "../../../plugin-api"
import {
  NO_KIND_VIEW,
  useKindView,
  usePluginState,
  useReadPluginState,
  useRecord,
  useResetPluginState,
  useSetPluginState,
} from "../../../plugin-api/ui"
import { NO_OCCUPANT } from "../../base"
import { putForLandmark, useLandmarkPrepare, useLandmarkRef, useWorkroomRows } from "../../base/ui"
import { PICKED, type Picked, WORKROOM_SUBJECT } from "../control-center"
import { kit } from "../kit"
import { pickedRow } from "../participants/rows"
import { Disclosure } from "../screen/compact"
import { PICKED_DETAIL } from "../slots"
import { WORKROOM_BUTTONS_LANDMARK, WORKROOM_FRAME_LANDMARK } from "../usage-tour"
import { WorkroomView } from "./WorkroomView"

export function WorkroomFooter() {
  const chosen = usePluginState(kit, PICKED)
  const rows = useWorkroomRows()
  const pickedOf = (kind: string) => (chosen !== NO_STATE && chosen.kind === kind ? chosen.id : NO_STATE)
  const picked = pickedRow(rows, pickedOf(WORKROOM_SUBJECT))
  const frameRef = useWorkroomFrameRef(rows)
  // ワークルームのほかの種類を選んでいれば、その物を確かめて渡す
  if (chosen === NO_STATE || chosen.kind === WORKROOM_SUBJECT)
    return <WorkroomView row={picked} detail={undefined} frameRef={frameRef} />
  return <OtherPicked row={picked} other={chosen} frameRef={frameRef} />
}

// ワークルームの枠に付ける ref: 枠のランドマークと、枠と枠のボタンのランドマークの準備（AI のいるワークルームを選んでいなければ、AI のいる最初の 1 つを選ぶ。
// スポットを離れると、選んだままなら前の選びに戻す。AI のいるワークルームが無ければ何もしない）
function useWorkroomFrameRef(rows: ReturnType<typeof useWorkroomRows>): (el: HTMLElement | null) => void {
  const read = useReadPluginState(kit, PICKED)
  const set = useSetPluginState(kit, PICKED)
  const reset = useResetPluginState(kit, PICKED)
  const prepare = () => {
    const now = read()
    const occupied = rows.filter(r => r.participant !== NO_OCCUPANT)
    if (now !== NO_STATE && now.kind === WORKROOM_SUBJECT && occupied.some(r => r.room.id === now.id)) return () => {}
    const first = occupied[0]
    if (!first) return () => {}
    const write = (to: Picked | typeof NO_STATE) => (to === NO_STATE ? reset() : set(to))
    return putForLandmark<Picked | typeof NO_STATE>(read, write, { kind: WORKROOM_SUBJECT, id: first.room.id })
  }
  const named = useLandmarkRef<HTMLElement>(WORKROOM_FRAME_LANDMARK.id)
  const frame = useLandmarkPrepare<HTMLElement>(WORKROOM_FRAME_LANDMARK.id, prepare)
  // 一行に畳んだ枠にはボタンがまだ無い。ボタンを指す間だけ詳細を広げる。
  const disclosure = useContext(Disclosure)
  const buttons = useLandmarkPrepare<HTMLElement>(WORKROOM_BUTTONS_LANDMARK.id, () => {
    const restore = prepare()
    if (!disclosure || !rows.some(r => r.participant !== NO_OCCUPANT)) return restore
    disclosure.showButtons(true)
    return () => {
      disclosure.showButtons(false)
      restore()
    }
  })
  return useCallback(
    (el: HTMLElement | null) => {
      named(el)
      frame(el)
      buttons(el)
    },
    [named, frame, buttons],
  )
}

// ワークルームのほかの種類 other を選んでいるとき: そのレコードが在り、その種類を名乗るウィジェットがスロット picked-detail に在るときだけ、それを描かせる（無ければ選んでいないのと同じ）
function OtherPicked({
  row,
  other,
  frameRef,
}: {
  row: ReturnType<typeof pickedRow>
  other: Picked
  frameRef: (el: HTMLElement | null) => void
}) {
  const record = useRecord(other.kind as Parameters<typeof useRecord>[0], other.id)
  const view = useKindView(PICKED_DETAIL, other.kind)
  return (
    <WorkroomView
      row={row}
      detail={record !== NO_RECORD && view !== NO_KIND_VIEW ? other : undefined}
      frameRef={frameRef}
    />
  )
}
