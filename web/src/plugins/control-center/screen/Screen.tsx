// コントロールセンターの画面: サイドカラム（スロット side-column に置かれたウィジェット。利用者パネル・プロジェクトの一覧・参加者リスト・ほかのホストなど。選んでいる物を渡す）と、
// コンテンツエリア（スロット content-areas に置かれた画面を重ねて、出す方を替える。プロジェクト・書庫・郵便箱など）。
// コンテンツエリアの下にはフッタフレームを 1 つ置き、出している画面の定義の footer が名指す物（スロット footer-frames に置いたウィジェット）を描く。フッタフレームを出す画面はその上のメインフレームに描き、
// 同じフッタを名指す画面どうしを替えても、フッタフレームは動かずに上だけが替わる。出している画面がコンテンツエリアの全部を覆う名乗り（AreaModal）の間は、フッタフレームも暗くして押せなくする。フッタフレームを出さない画面の間と、画面いっぱいを使う名乗りの間は、枠が出ていく（retreatOf）。
// コンテンツエリアに出す画面は、このスクリーンの値として画面の場所に入る（CONTENT_AREA。どれを出すかは areas.tsx）
import { memo, type ReactNode, useMemo, useRef, useState } from "react"
import { usePluginState, useSlotWidgetIds, useUiCatalog } from "../../../plugin-api/ui"
import {
  ControlCenterMaximizeScope,
  joinRefs,
  showPickedRow,
  useAnchorsScroll,
  useBookmarksAtEdge,
  useControlCenterCovered,
  useControlCenterMaximized,
  useLandmarkRef,
  useResize,
  useRevealable,
} from "../../base/ui"
import { PICKED } from "../control-center"
import { kit } from "../kit"
import { FOOTER_FRAMES, SIDE_COLUMN, USER_PANEL, WORKROOM_FOOTER } from "../slots"
import { CONTENT_AREA_LANDMARK } from "../usage-tour"
import { useContentAreas } from "./areas"
import { CompactBar } from "./CompactBar"
import { Compact, Disclosure } from "./compact"
import { footerOf, NO_FOOTER, retreatOf } from "./frame"
import styles from "./Screen.module.css"
import { ScreenPane } from "./ScreenPane"
import { SideColumnSlot } from "./SideColumnSlot"

// コンテンツエリアに出す画面の中身。スクリーンの状態（幅が狭いか・メニューの開け閉めなど）が変わっても、画面の中身は描き直さない
const ContentAreaView = memo(({ View }: { View: () => ReactNode }) => <View />)

export function ControlCenterScreen() {
  const contentLandmark = useLandmarkRef<HTMLDivElement>(CONTENT_AREA_LANDMARK.id)
  const chosen = usePluginState(kit, PICKED)
  const { widgets } = useUiCatalog()
  const footers = useSlotWidgetIds(FOOTER_FRAMES)
  const { screens: areas, current } = useContentAreas()
  const screen = useRef<HTMLDivElement>(null)
  const layout = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(false)
  const [single, setSingle] = useState(false)
  const [menuOpen, setMenu] = useState(false)
  const [participants, setParticipants] = useState(false)
  const [opened, setOpened] = useState(false)
  const [buttons, showButtons] = useState(false)
  const expanded = opened || buttons
  const [count, setCount] = useState(0)
  const side = useSlotWidgetIds(SIDE_COLUMN)
  const close = () => {
    setParticipants(false)
    setMenu(false)
  }
  useResize(screen, ({ w }) => {
    setCompact(w < 1000)
    if (w >= 1000) close()
  })
  useResize(layout, ({ w }) => {
    setSingle(w < 640)
    if (w >= 640) setOpened(false)
  })
  // キーやしおりから別の画面に移ったときにも、メニューと参加者を閉じる。
  const last = useRef(current?.id)
  const previous = useRef<string>(undefined)
  if (current?.id !== last.current) {
    previous.current = last.current
    last.current = current?.id
    if (menuOpen || participants) close()
  }
  // ツアーの間だけ、指された物のある側を開く。離したときには利用者の選択に戻す。
  const column = useRef<HTMLDivElement>(null)
  const [held, setHeld] = useState<"menu" | "people" | "content">()
  const hold = useRevealable({
    hold: el => {
      setHeld(column.current?.contains(el) ? (el.closest('[data-side="people"]') ? "people" : "menu") : "content")
      return () => setHeld(undefined)
    },
  })
  const menu = compact && (held ? held === "menu" : menuOpen)
  const people = compact && (held ? held === "people" : participants)
  const named = people ? WORKROOM_FOOTER : current?.footer
  const retreat = retreatOf(named !== undefined, useControlCenterMaximized())
  // 出している画面がコンテンツエリアの全部を覆っている間は、フッタフレームも薄く暗くして押せなくする
  const covered = useControlCenterCovered()
  // 狭い帯を出している間は、しおりを帯の右端に寄せる
  const barShown = compact && !retreat.left
  useBookmarksAtEdge(barShown)
  // 前に描いたフッタ（フッタフレームを出さない画面の間も、退いていく物を描いたままにする）
  const drawn = useRef<string>(NO_FOOTER)
  drawn.current = footerOf(named, footers, drawn.current)
  const footerId = drawn.current
  const Footer = footerId === NO_FOOTER ? undefined : (widgets.get(footerId)?.view as (() => ReactNode) | undefined)
  // 最初の表示では滑り込ませず、画面を替えたあとから滑り込ませる（ボタンでもキーでも。出した画面が最初の物から替わったら、あとはずっと滑り込ませる）
  const first = useRef(current?.id)
  const switched = useRef(false)
  if (current?.id !== first.current) switched.current = true
  const folded = single && footerId === WORKROOM_FOOTER
  const mode = menu ? "menu" : people ? "people" : "closed"
  const hidden = retreat.left || (compact && mode === "closed")
  const scroll = useAnchorsScroll(kit.name("side-column-scroll"))
  const columnRef = useMemo(
    () =>
      joinRefs<HTMLDivElement>(scroll, el => {
        column.current = el
      }),
    [scroll],
  )
  const layoutRef = useMemo(
    () =>
      joinRefs<HTMLDivElement>(hold, el => {
        layout.current = el
      }),
    [hold],
  )
  // 詳細を広げたり左列へ戻したりしたときも、選んだ行が見えるところまで一覧を送る。
  useResize(column, () => {
    if (hidden || menu) return
    if (column.current) showPickedRow(column.current)
  })
  return (
    <Compact.Provider value={compact ? { count, people, close } : undefined}>
      <div
        className={styles.screen}
        ref={screen}
        data-compact={compact}
        data-compact-center={barShown}
        data-room={folded ? (expanded ? "open" : "closed") : undefined}
      >
        <div className={styles.layout} ref={layoutRef}>
          {barShown && (
            <CompactBar
              menu={menu}
              people={people}
              hasPanel={side.includes(USER_PANEL)}
              onMenu={() => setMenu(!menu)}
              onPeople={() => {
                setMenu(false)
                setParticipants(!people)
              }}
              setCount={setCount}
            />
          )}
          {compact && menu && (
            <button
              type="button"
              tabIndex={-1}
              className={styles.mask}
              aria-hidden="true"
              onClick={() => setMenu(false)}
            />
          )}
          <div
            ref={columnRef}
            className={styles.left}
            data-mode={compact ? mode : undefined}
            onKeyDown={e => {
              if (e.key === "Escape" && menu) setMenu(false)
            }}
            data-max={retreat.left}
            aria-hidden={hidden}
            inert={hidden}
          >
            <SideColumnSlot picked={chosen} menuHidden={compact && !menu} peopleHidden={compact && (!people || menu)} />
          </div>
          <div className={styles.content} inert={compact && menu} data-max={retreat.left} ref={contentLandmark}>
            {areas.map(({ id, footer, View }) => (
              <ScreenPane
                key={id}
                shown={!people && id === current?.id}
                previous={id === previous.current}
                slideIn={switched.current}
              >
                <ControlCenterMaximizeScope shown={!people && id === current?.id}>
                  {footer !== undefined ? (
                    <div className={styles.overRoom}>
                      <div className={styles.aboveRoom} data-max={retreat.footer}>
                        <ContentAreaView View={View} />
                      </div>
                    </div>
                  ) : (
                    <ContentAreaView View={View} />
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
                <ControlCenterMaximizeScope shown={named !== undefined}>
                  <Disclosure.Provider
                    value={folded ? { expanded, toggle: () => setOpened(!opened), showButtons } : undefined}
                  >
                    <Footer key={footerId} />
                  </Disclosure.Provider>
                </ControlCenterMaximizeScope>
              </div>
            )}
          </div>
        </div>
      </div>
    </Compact.Provider>
  )
}
