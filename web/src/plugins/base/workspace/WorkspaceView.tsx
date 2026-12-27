// workspace のビュー（ウィジェット workspace）: ステージの並びを描き、ステージごとにステージのスロットを描く。並べ方は workspace の arrangement に従う。
// ステージ 1 つは、上の行（stage-top）・本体（stage-body。左に stage-side）・下の行（stage-bottom）と、浮かぶ右上の角（stage-corner）・左下（stage-bottom-left）。何を置くかは UI マッピングが決める。
// 下の行にポインタが乗っているかを、下の行に置いたウィジェットに渡す（bottom-hover.tsx）。下の行の空きの右クリックで、ブックの並びを選ぶメニューを開く（footer-row-menu.tsx）。
// 右上の角は、ステージの中身が縦にスクロールするとき右端に出るスクロールバーに重ならないよう、スクロールバーの幅（この画面で測った値）だけ内側に浮かべる。
// 分けているときは、カレントのステージの下の行の色を少し変えて示す。左のステージの幅を arrangement の share の割合にし、ステージの境目をドラッグすると share が変わる（ダブルクリックで真ん中に戻る）。
// ドラッグでは、並べた枠の左からポインタまでの長さと枠の幅をそのまま store に渡す（境目の部品は SplitHandle。割合の計算と収め方は workspace の側）。
// ステージの並びの右に右サイドパネルを置く。開いている間は、開いたステージを広げ、もう片方のステージの幅を 0 にする（share は変えないので、閉じれば元の割合に戻る）。
// 下の行の「□」でステージを広げている間（WIDE_STAGE）も同じ。
// 隠れた側のステージがカレントになったら（ほかの画面や AI が、そこに開いているブックを開いたときなど）、左右が見える形に戻す
// 左サイドパネルは窓の左（window/WindowView.tsx）にあり、開けばこの画面ごと押し縮める
import { type CSSProperties, useLayoutEffect, useRef, useState } from "react"
import { useShallow } from "zustand/react/shallow"
import { previewing } from "../../../core/stage"
import { screenOf, stageIn } from "../../../core/window"
import type { MatomezuState } from "../../../store/state"
import { usePluginState, useResetPluginState } from "../../../ui/plugin-state-hooks"
import { Slot } from "../../../ui/Slot"
import { StageScope } from "../../../ui/scope"
import { useScreenIdHere } from "../../../ui/screen-context"
import { useMatomezuState, useStoreActions } from "../../../ui/store-context"
import { useHoldsContents } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { useLandmarkRef } from "../landmark/landmarks"
import {
  PressClosedContext,
  useCloseRightSidePanelAt,
  useOpenedRightSidePanel,
  useSidePanelSliding,
} from "../right-side-panel/hooks"
import { RightSidePanel } from "../right-side-panel/RightSidePanel"
import { columnGrow } from "../right-side-panel/state"
import { shownWideStage, WIDE_STAGE } from "../stage/states"
import { FOOTER_ROW_LANDMARK } from "../usage-tour/page-tour-landmarks"
import footerRow from "../utils/FooterRow.module.css"
import { CUTOUT_SNUG_MARK } from "../utils/layer"
import { SplitHandle } from "../utils/SplitHandle"
import { SLIDE_MS } from "../window/slide"
import { BottomHoverContext } from "./bottom-hover"
import { useFooterRowMenu } from "./footer-row-menu"
import { STAGE_BODY, STAGE_BOTTOM, STAGE_BOTTOM_LEFT, STAGE_CORNER, STAGE_SIDE, STAGE_TOP } from "./slots"
import styles from "./WorkspaceView.module.css"

export function WorkspaceView() {
  // 描いている場所のブックスクリーンの中（スクリーンの外で描いたときは、いちばん最近カレントスクリーンにしたブックスクリーンの中）
  const here = useScreenIdHere()
  const mine = (s: MatomezuState) => s.window.screens.find(x => x.id === here)?.stages ?? screenOf(s.window)
  const ids = useMatomezuState(useShallow(s => mine(s).stages.map(st => st.id)))
  const direction = useMatomezuState(s => mine(s).arrangement.direction)
  const share = useMatomezuState(s => mine(s).arrangement.share)
  const current = useMatomezuState(s => mine(s).current)
  const { moveDivider, evenDivider } = useStoreActions()
  const ref = useRef<HTMLElement>(null)
  const [scrollbar, setScrollbar] = useState(0)
  useLayoutEffect(() => setScrollbar(scrollbarWidth()), [])
  const narrow = useMatomezuState(s => s.narrowForStages)
  const split = !narrow && ids.length === 2
  const right = useOpenedRightSidePanel()?.stage ?? null
  const wide = usePluginState(kit, WIDE_STAGE)
  // 広げるステージ: 右サイドパネルを開いたステージ。無ければ、下の行の「□」で広げたステージ
  const panel = right ?? shownWideStage(ids, wide)
  const visible = narrow ? [current] : ids
  // カレントのステージが隠れているか（状態を残すと、広げていたステージを押したときにまた広がるので、見え方でなく状態を消す）
  const currentHidden = panel !== null && ids.includes(panel) && current !== panel
  const unwiden = useResetPluginState(kit, WIDE_STAGE)
  const closePanel = useCloseRightSidePanelAt()
  useLayoutEffect(() => {
    if (!currentHidden) return
    unwiden()
    if (right !== null) closePanel(right)
  }, [currentHidden, right, unwiden, closePanel])
  const sliding = useSidePanelSliding(panel)
  const pressClosed = useRef(false)
  return (
    <main
      ref={ref}
      className={`${styles.workspace} ${styles[direction] ?? ""} ${sliding ? styles.sliding : ""}`}
      style={
        {
          ["--scrollbar-w" as string]: `${scrollbar}px`,
          ["--side-panel-slide" as string]: `${SLIDE_MS}ms`,
        } as CSSProperties
      }
    >
      <PressClosedContext.Provider value={pressClosed}>
        {visible.map((stage, i) => (
          <div
            key={stage}
            className={styles.column}
            data-current={split && stage === current}
            data-hidden={panel !== null && stage !== panel}
            inert={panel !== null && stage !== panel}
            style={split ? { flexGrow: columnGrow(stage, i, panel, share) } : undefined}
          >
            {i === 1 && panel === null && (
              <SplitHandle
                direction="row"
                frame={ref}
                onMove={moveDivider}
                onReset={() => evenDivider()}
                className={styles.divider}
                data-divider
              />
            )}
            <StageColumn stage={stage} />
          </div>
        ))}
        <RightSidePanel />
      </PressClosedContext.Provider>
    </main>
  )
}

// この画面で、縦のスクロールバーが取る幅（px。幅を取らずに重ねて出す環境では 0）
function scrollbarWidth(): number {
  const probe = document.createElement("div")
  probe.style.cssText = "position:absolute;top:-200px;width:100px;height:100px;overflow:scroll"
  document.body.append(probe)
  const width = probe.offsetWidth - probe.clientWidth
  probe.remove()
  return width
}

// ステージ 1 つの中身。中の物の描いている場所を、そのステージにする（ui/scope.tsx）。
// 印刷プレビューの間は、ステージの中身のほか（上・下の行と角）を出さない（中身の操作の道具を出さないため）。
// 開いている物の中身が届くまでも、ステージの中身のほかを出さない（ステージも中身を描かない）
function StageColumn({ stage }: { stage: string }) {
  const previewed = useMatomezuState(s => {
    const st = stageIn(s.window, stage)
    return !!st && previewing(st)
  })
  const held = useHoldsContents(stage)
  const inPreview = previewed || !held
  return (
    <StageScope stage={stage}>
      {!inPreview && (
        <div className={styles.top}>
          <Slot name={STAGE_TOP} props={{}} />
        </div>
      )}
      <div className={styles.body}>
        {!inPreview && (
          <div className={styles.side}>
            <Slot name={STAGE_SIDE} props={{}} />
          </div>
        )}
        <div className={styles.cell}>
          <Slot name={STAGE_BODY} props={{}} />
        </div>
        {!inPreview && (
          <div className={styles.bottomLeft}>
            <Slot name={STAGE_BOTTOM_LEFT} props={{}} />
          </div>
        )}
      </div>
      {!inPreview && <Bottom />}
      {!inPreview && (
        <div className={styles.corner}>
          <Slot name={STAGE_CORNER} props={{}} />
        </div>
      )}
    </StageScope>
  )
}

// 下の行。ポインタが乗っているかを中のウィジェットに渡し、空きの右クリックでブックの並びを選ぶメニューを開く
function Bottom() {
  const [hover, setHover] = useState(0)
  const landmark = useLandmarkRef<HTMLDivElement>(FOOTER_ROW_LANDMARK.id)
  const openMenu = useFooterRowMenu()
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 空きの右クリックはページのタブを選ぶ近道で、同じ事はタブでもキーでもできる
    <div
      ref={landmark}
      className={`${footerRow.row} ${styles.bottom}`}
      {...{ [CUTOUT_SNUG_MARK]: "" }}
      onPointerOver={() => setHover(n => n + 1)}
      onPointerLeave={() => setHover(0)}
      onContextMenu={openMenu}
    >
      <BottomHoverContext.Provider value={hover}>
        <Slot name={STAGE_BOTTOM} props={{}} />
      </BottomHoverContext.Provider>
    </div>
  )
}
