// コントロールセンターの画面: サイドカラム（スロット side-column に置かれたウィジェット。利用者パネル・プロジェクトの一覧・参加者リスト・ほかのホストなど。選んでいる物を渡す）と、
// コンテンツエリア（スロット content-areas に置かれた画面を重ねて、出す方を替える。プロジェクト・書庫・郵便箱など）。
// コンテンツエリアの下にはフッタフレームを 1 つ置き、出している画面の定義の footer が名指す物（スロット footer-frames に置いたウィジェット）を描く。フッタフレームを出す画面はその上のメインフレームに描き、
// 同じフッタを名指す画面どうしを替えても、フッタフレームは動かずに上だけが替わる。出している画面がコンテンツエリアの全部を覆う名乗り（AreaModal）の間は、フッタフレームも暗くして押せなくする。フッタフレームを出さない画面の間と、画面いっぱいを使う名乗りの間は、枠が出ていく（retreatOf）。
// コンテンツエリアに出す画面は、このスクリーンの値として画面の場所に入る（CONTENT_AREA。どれを出すかは areas.tsx）
import { type ReactNode, useRef } from "react"
import { Slot, usePluginState, useSlotWidgetIds, useUiCatalog } from "../../../plugin-api/ui"
import {
  ControlCenterMaximizeScope,
  useControlCenterCovered,
  useControlCenterMaximized,
  useLandmarkRef,
} from "../../base/ui"
import { PICKED } from "../control-center"
import { kit } from "../kit"
import { FOOTER_FRAMES, SIDE_COLUMN } from "../slots"
import { CONTENT_AREA_LANDMARK } from "../usage-tour"
import { useContentAreas } from "./areas"
import { footerOf, NO_FOOTER, retreatOf } from "./frame"
import styles from "./Screen.module.css"
import { ScreenPane } from "./ScreenPane"

export function ControlCenterScreen() {
  const contentLandmark = useLandmarkRef<HTMLDivElement>(CONTENT_AREA_LANDMARK.id)
  const chosen = usePluginState(kit, PICKED)
  const { widgets } = useUiCatalog()
  const footers = useSlotWidgetIds(FOOTER_FRAMES)
  const { screens: areas, current } = useContentAreas()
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
  // それまで出していた画面（滑り込む間、その裏に見せる。出した画面が替わったら、それまで出していた物になる）
  const last = useRef(current?.id)
  const previous = useRef<string>(undefined)
  if (current?.id !== last.current) {
    previous.current = last.current
    last.current = current?.id
  }
  return (
    <div className={styles.screen}>
      <div className={styles.layout}>
        <div className={styles.left} data-max={retreat.left} aria-hidden={retreat.left} inert={retreat.left}>
          <Slot name={SIDE_COLUMN} props={{ picked: chosen }} />
        </div>
        <div className={styles.content} data-max={retreat.left} ref={contentLandmark}>
          {areas.map(({ id, footer, View }) => (
            <ScreenPane
              key={id}
              shown={id === current?.id}
              previous={id === previous.current}
              slideIn={switched.current}
            >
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
