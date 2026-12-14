// 左サイドパネルの入れ物: 窓の左に、上から下まで出す（window/WindowView.tsx が描く）。開いている間は、右にある画面（ブックスクリーンかコントロールセンター）を押し縮める（窓が狭ければ、画面の幅が 0 になる）。
// 上にタブの行と閉じるボタンを置き、中身は、開く側が渡したタブの組のうち開いているタブの 1 つだけを、渡された物のまま描く。タブの名前はウィジェットの定義の leftSidePanel.title。
// 開いたら中にフォーカスを入れ、Esc は左サイドパネルのキーの範囲で閉じる。外を押しても閉じない（閉じるのは、閉じるボタン・Esc・開くボタン）

import { type ReactNode, useCallback, useEffect, useRef } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { useMessages, useT } from "../../../ui/i18n"
import { usePluginState } from "../../../ui/plugin-state-hooks"
import { PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { StageScope } from "../../../ui/scope"
import { useUiCatalog } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { LEFT_SIDE_PANEL_LANDMARK } from "../landmark/landmark"
import { useLandmarkRef } from "../landmark/landmarks"
import { useCloseLeftSidePanel, useSetLeftSidePanelTab } from "./hooks"
import styles from "./LeftSidePanel.module.css"
import { LEFT_SIDE_PANEL } from "./slots"
import { LEFT_SIDE_PANEL_STATE, type LeftSidePanelEntry, type LeftSidePanelHeld } from "./state"

const LEFT_SIDE_PANEL_WIDTH = 400 // 開いているときの幅（px。窓より広ければ窓の幅になる）

export function LeftSidePanel() {
  const t = useMessages(kit)
  const held = usePluginState(kit, LEFT_SIDE_PANEL_STATE)
  const opened = held === NO_STATE ? null : held
  const width = opened ? `min(${LEFT_SIDE_PANEL_WIDTH}px, 100vw)` : 0
  return (
    <aside
      className={styles.panel}
      style={{ width }}
      aria-hidden={!opened}
      inert={!opened}
      aria-label={t("Left side panel")}
      data-left-side-panel
    >
      {opened && <Opened open={opened} width={width} />}
    </aside>
  )
}

function Opened({ open, width }: { open: LeftSidePanelHeld; width: string | number }) {
  const t = useMessages(kit)
  const tr = useT()
  const ref = useRef<HTMLDivElement>(null)
  const landmark = useLandmarkRef<HTMLDivElement>(LEFT_SIDE_PANEL_LANDMARK.id)
  const refs = useCallback(
    (el: HTMLDivElement | null) => {
      ref.current = el
      landmark(el)
    },
    [landmark],
  )
  const close = useCloseLeftSidePanel()
  const setTab = useSetLeftSidePanelTab()
  const widgets = useUiCatalog().widgets
  // 開いたら中にフォーカスを入れる（Esc を左サイドパネルのキーの範囲で受けるため）
  useEffect(() => {
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true })
  }, [])
  const current = open.entries.find(e => e.tab === open.tab)
  return (
    <div ref={refs} className={styles.opened} style={{ width }} tabIndex={-1} data-key-scope={LEFT_SIDE_PANEL}>
      <div className={styles.head}>
        <div className={styles.tabs} role="tablist">
          {open.entries.map(({ tab: id }) => {
            const title = widgets.get(id)?.leftSidePanel?.title
            const useCount = widgets.get(id)?.leftSidePanel?.useCount
            return (
              <button
                key={id}
                type="button"
                role="tab"
                className={styles.tab}
                aria-selected={id === open.tab}
                onClick={() => setTab(id)}
              >
                {title ? tr(title) : id}
                {useCount && (
                  // 数を読むフックが投げたら、そのタブの数を出さない
                  <PluginViewBoundary origin={{ kind: kit.name("left-side-panel-count"), id }} fallback={null}>
                    <TabCount use={useCount} />
                  </PluginViewBoundary>
                )}
              </button>
            )
          })}
        </div>
        <button type="button" className={styles.close} aria-label={t("Close the left side panel")} onClick={close}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>
      <div className={styles.body} role="tabpanel">
        {current && <Content entry={current} stage={open.stage} />}
      </div>
    </div>
  )
}

// 開いているタブの中身: 開いているタブのウィジェットを、開く側が渡した物のまま描く。ステージの物を見せるタブは、見せるステージ stage を描いている場所にする（ui/scope.tsx）
function Content({ entry, stage }: { entry: LeftSidePanelEntry; stage: string | null }) {
  const widget = useUiCatalog().widgets.get(entry.tab)
  const View = widget?.view as ((props: unknown) => ReactNode) | undefined
  if (!View) return null
  const view = <View {...(entry.props as object)} />
  return widget?.leftSidePanel?.scope === "stage" && stage !== null ? (
    <StageScope stage={stage}>{view}</StageScope>
  ) : (
    view
  )
}

// タブに出す数（未読など。0 なら出さない）
function TabCount({ use }: { use: () => number }) {
  const n = use()
  return n > 0 ? <span className={styles.tabCount}>{n > 99 ? "99+" : n}</span> : null
}
