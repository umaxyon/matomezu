// 右サイドパネルの入れ物: ステージの並びの右に、窓の上から下まで出す。幅は開いている中身のウィジェットの定義の rightSidePanel（無ければ既定の幅。窓より広ければ窓の幅で、ステージを覆う）で、
// 開け閉めのときは幅を動かす（動きを減らす設定では動かさない）。見出しに閉じるボタンを置き、中身は、UI マッピングがスロットに置いたウィジェットのうち開いている 1 つだけを描く。
// 窓に 1 つだけで、ほかのステージでも開いていれば、カレントでない方を閉じる。左サイドパネルは窓の左にあり（window/WindowView.tsx）、開けば画面ごと押し縮めて並ぶ。開いたら中にフォーカスを入れ、Esc は右サイドパネルのキーの範囲で閉じる。
// 外を左ボタンで押したら閉じる（ステージの道具がずらす道具のときと、ダイアログ・メニュー・トースト・ツールバー・左サイドパネルを押したときは閉じない。右ボタンはメニューと道具のアイコンを出すので閉じない）。
// 開いたステージで開いているブックかページが替わったとき、分けたり分けるのをやめたりしたときも閉じる

import { type ReactNode, useContext, useEffect, useRef } from "react"
import { NO_STAGE } from "../../../core/stage"
import { screenOf, stageIn, workspaceOf } from "../../../core/window"
import { stageView, toolOf } from "../../../core/workspace"
import { useStageAt } from "../../../ui/at-hooks"
import { useMessages } from "../../../ui/i18n"
import { StageScope } from "../../../ui/scope"
import { useActor, useLayout, useMatomezuState, useReadState } from "../../../ui/store-context"
import { useCoreCatalog, useUiCatalog } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { inTextAssist } from "../text/text-target"
import { POPUP_KEEPS } from "../utils/popup-keeps"
import {
  PressClosedContext,
  useCloseRightSidePanelAt,
  useOpenedRightSidePanel,
  useStagesWithRightSidePanel,
} from "./hooks"
import styles from "./RightSidePanel.module.css"
import { RIGHT_SIDE_PANEL } from "./slots"
import { pressCloses, type RightSidePanelOpen, stillOn } from "./state"

const WIDTH = 480 // 中身のウィジェットが幅を書いていないときの幅（px。PC のブラウザの窓をいちばん狭くしても入る幅）

// 押しても右サイドパネルを閉じない所（ダイアログ・メニュー・トースト・道具を替えるツールバー・左サイドパネル）
const KEEPS = `${POPUP_KEEPS}, [role=toolbar], [data-left-side-panel]`

export function RightSidePanel() {
  const t = useMessages(kit)
  // 開いている中身が、UI マッピングがスロットに置いたウィジェットでなければ開かない
  const placed: readonly string[] = useLayout().slots[RIGHT_SIDE_PANEL] ?? []
  const found = useOpenedRightSidePanel()
  const opened = found && placed.includes(found.open.widget) ? found : null
  const widgets = useUiCatalog().widgets
  const widget = opened ? widgets.get(opened.open.widget) : undefined
  const width = opened ? `min(${widget?.rightSidePanel?.width ?? WIDTH}px, 100vw)` : 0
  const ref = useRef<HTMLElement>(null)
  const close = useCloseRightSidePanelAt()
  const read = useReadState()
  const catalog = useCoreCatalog()
  const actor = useActor()
  const pressClosed = useContext(PressClosedContext)
  // 窓に 1 つ: 開いているのと別のステージでも開いていれば閉じる
  const all = useStagesWithRightSidePanel()
  useEffect(() => {
    for (const stage of all) if (stage !== found?.stage) close(stage)
  }, [all, found?.stage, close])
  // 押すたびに、この押しで閉じたかを決める（決め方は state.ts の pressCloses）
  const stage = opened?.stage ?? null
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      pressClosed.current = false
      const target = e.target instanceof Element ? e.target : null
      if (!stage || !target) return
      const s = read()
      const tool = toolOf(catalog, workspaceOf(s.window, stage), stage, s, actor)
      const inside = ref.current?.contains(target) ?? false
      const st = stageIn(s.window, stage)
      const pans = !!st && stageView(catalog, st, tool).pans // 紙をずらしているか（ずらす道具の間と、印刷プレビューの間）
      if (!pressCloses({ button: e.button, inside, kept: !!target.closest(KEEPS) || inTextAssist(target), pans }))
        return
      pressClosed.current = true
      close(stage)
    }
    document.addEventListener("pointerdown", onPointerDown, true)
    return () => document.removeEventListener("pointerdown", onPointerDown, true)
  }, [stage, read, catalog, actor, close, pressClosed])
  return (
    <aside
      ref={ref}
      className={styles.panel}
      style={{ width }}
      aria-hidden={!opened}
      inert={!opened}
      aria-label={t("Right side panel")}
    >
      {opened && (
        <Opened
          key={`${opened.stage} ${opened.open.widget} ${opened.open.subject}`}
          stage={opened.stage}
          open={opened.open}
          width={width}
        />
      )}
    </aside>
  )
}

function Opened({ stage, open, width }: { stage: string; open: RightSidePanelOpen; width: string | number }) {
  const t = useMessages(kit)
  const ref = useRef<HTMLDivElement>(null)
  const close = useCloseRightSidePanelAt()
  const view = useStageAt(stage)
  const stages = useMatomezuState(s => screenOf(s.window).stages.length)
  // 開いたら中にフォーカスを入れる（Esc を右サイドパネルのキーの範囲で受けるため。中の物がもう取っていれば、そのまま）
  useEffect(() => {
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true })
  }, [])
  // 開いたときのブックかページから替わったか、ステージの数が変わったら閉じる
  const first = useRef(stages)
  const moved = view !== NO_STAGE && !stillOn(open, view)
  useEffect(() => {
    if (moved || stages !== first.current) close(stage)
  }, [moved, stages, stage, close])
  return (
    <div ref={ref} className={styles.opened} style={{ width }} tabIndex={-1} data-key-scope={RIGHT_SIDE_PANEL}>
      <div className={styles.head}>
        <button
          type="button"
          className={styles.close}
          aria-label={t("Close the right side panel")}
          onClick={() => close(stage)}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>
      <div className={styles.body}>
        <Content stage={stage} widget={open.widget} />
      </div>
    </div>
  )
}

// 開いている中身: UI マッピングが右サイドパネルのスロットに置いたウィジェットのうち、開いている 1 つだけを描く。描いている場所は、開いたステージ
function Content({ stage, widget }: { stage: string; widget: string }) {
  const View = useUiCatalog().widgets.get(widget)?.view as (() => ReactNode) | undefined
  return View ? (
    <StageScope stage={stage}>
      <View />
    </StageScope>
  ) : null
}
