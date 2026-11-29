// コントロールセンターの画面: 左の列（利用者パネル・ワークルーム/参加者の一覧）と、コンテンツエリア（スロット content-areas に置かれた画面を重ねて、出す方を替える。プロジェクト・書庫・郵便箱など）。
// 左の列の利用者パネルと参加者の一覧の間には スロット side、参加者の一覧の下にはスロット below-participants（選んでいる物を渡す）に置かれたウィジェットが入る。
// ワークルームの枠を残す画面（contentArea.frame が workroom）は上に置き、下にワークルームの枠を 1 つ置く（その画面どうしを替えても、枠は動かずに上だけが替わる。枠を退かせる画面の間は、枠が下へ退く）。画面いっぱいを使う名乗りの間は、枠が出ていく（retreatOf）。
// コンテンツエリアに出す画面は、このスクリーンの値として画面の場所に入る（CONTENT_AREA。値が無いか、その画面が置かれていなければプロジェクト。プロジェクトも無ければ並びの最初）。選んでいる物（ワークルーム・ビジター・ほかの種類のどれか 1 つ）も画面の場所に入る（PICKED。履歴には積まない）
import { type ReactNode, useState } from "react"
import { NO_RECORD, NO_STATE } from "../../plugin-api"
import {
  NO_KIND,
  NO_KIND_VIEW,
  Slot,
  useKindView,
  usePluginState,
  useRecord,
  useSetPluginState,
  useSlotWidgetIds,
  useUiCatalog,
} from "../../plugin-api/ui"
import { ControlCenterMaximizeScope, useControlCenterMaximized, useVisitorRows, useWorkroomRows } from "../base/ui"
import { CONTENT_AREA, PARTICIPANT_KIND, PICKED, type Picked, WORKROOM_KIND } from "./control-center"
import { kit } from "./kit"
import { ParticipantListView } from "./ParticipantListView"
import { pickedRow, retreatOf } from "./rows"
import styles from "./Screen.module.css"
import { ScreenPane } from "./ScreenPane"
import { BELOW_PARTICIPANTS, CONTENT_AREA_EXTRA, CONTENT_AREAS, PICKED_DETAIL, PROJECTS_AREA, SIDE } from "./slots"
import { type ContentAreaTile, UserPanel } from "./UserPanel"
import { WorkroomView } from "./WorkroomView"

export function ControlCenterScreen() {
  const shownId = usePluginState(kit, CONTENT_AREA)
  const setContentArea = useSetPluginState(kit, CONTENT_AREA)
  const { widgets } = useUiCatalog()
  const areas = useSlotWidgetIds(CONTENT_AREAS).flatMap(id => {
    const w = widgets.get(id)
    const area = w?.[CONTENT_AREA_EXTRA]
    return w && area ? [{ ...area, id, View: w.view as () => ReactNode }] : []
  })
  const current = areas.find(a => a.id === shownId) ?? areas.find(a => a.id === PROJECTS_AREA) ?? areas[0]
  const retreat = retreatOf(current?.frame ?? "workroom", useControlCenterMaximized())
  const chosen = usePluginState(kit, PICKED)
  const rows = useWorkroomRows()
  const visitors = useVisitorRows()
  const pickedOf = (kind: string) => (chosen !== NO_STATE && chosen.kind === kind ? chosen.id : NO_STATE)
  const picked = pickedRow(rows, pickedOf(WORKROOM_KIND))
  const visitor = visitors.find(v => v.participant.id === pickedOf(PARTICIPANT_KIND))
  const detail = useOtherPicked(chosen)
  // 最初の表示では滑り込ませず、画面を替えたあとから滑り込ませる
  const [switched, setSwitched] = useState(false)
  const show = (to: string) => {
    if (to === current?.id) return
    setSwitched(true)
    setContentArea(to)
  }
  const tiles: ContentAreaTile[] = areas.map(a => ({ id: a.id, title: a.title, icon: a.icon }))
  return (
    <div className={styles.screen}>
      <div className={styles.layout}>
        <div className={styles.left} data-max={retreat.left} aria-hidden={retreat.left} inert={retreat.left}>
          <UserPanel areas={tiles} shown={current?.id} onShow={show} />
          <Slot name={SIDE} props={{}} />
          <ParticipantListView />
          <Slot name={BELOW_PARTICIPANTS} props={{ picked: chosen }} />
        </div>
        <div className={styles.content} data-max={retreat.left}>
          {areas.map(({ id, frame, View }) => (
            <ScreenPane key={id} shown={id === current?.id} slideIn={switched}>
              <ControlCenterMaximizeScope shown={id === current?.id}>
                {frame === "workroom" ? (
                  <div className={styles.overRoom}>
                    <div className={styles.aboveRoom} data-max={retreat.workroom}>
                      <View />
                    </div>
                  </div>
                ) : (
                  <View />
                )}
              </ControlCenterMaximizeScope>
            </ScreenPane>
          ))}
          <WorkroomView row={picked} visitor={visitor} detail={detail} hidden={retreat.workroom} />
        </div>
      </div>
    </div>
  )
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
