// コントロールセンターの画面: 左の列（利用者パネル・ワークルーム/参加者の一覧）と、コンテンツエリア（スロット content-areas に置かれた画面を重ねて、出す方を替える。プロジェクト・書庫・郵便箱など）。
// 左の列の利用者パネルと参加者の一覧の間には スロット side、参加者の一覧の下にはスロット below-participants（選んでいる物を渡す）に置かれたウィジェットが入る。
// コンテンツエリアの下にはフッタフレームを 1 つ置き、出している画面の定義の footer が名指す物（スロット footer-frames に置いたウィジェット）を描く。フッタフレームを出す画面はその上のメインフレームに描き、
// 同じフッタを名指す画面どうしを替えても、フッタフレームは動かずに上だけが替わる。出している画面がコンテンツエリアの全部を覆う名乗り（AreaModal）の間は、フッタフレームも暗くして押せなくする。フッタフレームを出さない画面の間と、画面いっぱいを使う名乗りの間は、枠が出ていく（retreatOf）。
// コンテンツエリアに出す画面は、このスクリーンの値として画面の場所に入る（CONTENT_AREA。値が無いか、その画面が置かれていなければプロジェクト。プロジェクトも無ければ並びの最初）
import { type ReactNode, useRef } from "react"
import type { CommandId } from "../../plugin-api"
import {
  Slot,
  useCommand,
  usePluginState,
  useSetPluginState,
  useSlotWidgetIds,
  useUiCatalog,
} from "../../plugin-api/ui"
import { ControlCenterMaximizeScope, useControlCenterCovered, useControlCenterMaximized } from "../base/ui"
import { CONTENT_AREA, PICKED } from "./control-center"
import { kit } from "./kit"
import { ParticipantListView } from "./ParticipantListView"
import { footerOf, NO_FOOTER, namesPlacedFooter, retreatOf } from "./rows"
import styles from "./Screen.module.css"
import { ScreenPane } from "./ScreenPane"
import { BELOW_PARTICIPANTS, CONTENT_AREA_TILE, CONTENT_AREAS, FOOTER_FRAMES, PROJECTS_AREA, SIDE } from "./slots"
import { type ContentAreaButton, UserPanel } from "./UserPanel"

export function ControlCenterScreen() {
  const shownId = usePluginState(kit, CONTENT_AREA)
  const setContentArea = useSetPluginState(kit, CONTENT_AREA)
  const chosen = usePluginState(kit, PICKED)
  const { widgets } = useUiCatalog()
  const footers = useSlotWidgetIds(FOOTER_FRAMES)
  const areas = useSlotWidgetIds(CONTENT_AREAS).flatMap(id => {
    const w = widgets.get(id)
    const tile = w?.[CONTENT_AREA_TILE]
    if (!w || !tile) return []
    const footer = namesPlacedFooter(tile.footer, footers) ? tile.footer : undefined
    return [{ id, title: tile.title, icon: tile.icon, command: tile.command, footer, View: w.view as () => ReactNode }]
  })
  const current = areas.find(a => a.id === shownId) ?? areas.find(a => a.id === PROJECTS_AREA) ?? areas[0]
  const retreat = retreatOf(current?.footer !== undefined, useControlCenterMaximized())
  // 出している画面がコンテンツエリアの全部を覆っている間は、フッタフレームも薄く暗くして押せなくする
  const covered = useControlCenterCovered()
  // 前に描いたフッタ（フッタフレームを出さない画面の間も、退いていく物を描いたままにする）
  const drawn = useRef<string>(NO_FOOTER)
  drawn.current = footerOf(current?.footer, footers, drawn.current)
  const footerId = drawn.current
  const Footer = footerId === NO_FOOTER ? undefined : (widgets.get(footerId)?.view as (() => ReactNode) | undefined)
  // 最初の表示では滑り込ませず、画面を替えたあとから滑り込ませる（ボタンでもキーでも。出した画面が最初の物から替わったら、あとはずっと滑り込ませる）
  const first = useRef(current?.id)
  const switched = useRef(false)
  if (current?.id !== first.current) switched.current = true
  const show = (to: string) => {
    if (to === current?.id) return
    setContentArea(to)
  }
  const buttons: ContentAreaButton[] = areas.map(a => ({ id: a.id, title: a.title, icon: a.icon, command: a.command }))
  return (
    <div className={styles.screen}>
      <div className={styles.layout}>
        <div className={styles.left} data-max={retreat.left} aria-hidden={retreat.left} inert={retreat.left}>
          <UserPanel areas={buttons} shown={current?.id} onShow={show} />
          <Slot name={SIDE} props={{}} />
          <ParticipantListView />
          <Slot name={BELOW_PARTICIPANTS} props={{ picked: chosen }} />
        </div>
        <div className={styles.content} data-max={retreat.left}>
          {areas.map(({ id, command, footer, View }) => (
            <ShownArea key={id} command={command}>
              <ScreenPane shown={id === current?.id} slideIn={switched.current}>
                <ControlCenterMaximizeScope shown={id === current?.id}>
                  {footer !== undefined ? (
                    <div className={styles.overRoom}>
                      <div className={styles.aboveRoom} data-max={retreat.footer}>
                        <View />
                      </div>
                    </div>
                  ) : (
                    <View />
                  )}
                </ControlCenterMaximizeScope>
              </ScreenPane>
            </ShownArea>
          ))}
          {Footer && (
            <div
              className={styles.footer}
              data-max={retreat.footer}
              data-covered={covered}
              aria-hidden={retreat.footer || covered}
              inert={retreat.footer || covered}
            >
              <ControlCenterMaximizeScope shown={current?.footer !== undefined}>
                <Footer key={footerId} />
              </ControlCenterMaximizeScope>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// 替えるコマンドのある画面は、そのコマンドを出さない窓（ビジターの窓の郵便箱）では描かない
function ShownArea({ command, children }: { command: CommandId | undefined; children: ReactNode }) {
  return command === undefined ? children : <ShownByCommand command={command}>{children}</ShownByCommand>
}

function ShownByCommand({ command, children }: { command: CommandId; children: ReactNode }) {
  return useCommand(command).shown ? children : null
}
