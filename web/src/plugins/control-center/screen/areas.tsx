// スロット content-areas に置かれたウィジェットを、利用者パネルのボタンの並び（tiles）と、コンテンツエリアに出す画面（screens）に読む。
// 左サイドパネルを開け閉めするボタン（content-area-tile の leftSidePanel）は画面でなく、出している画面（プラグイン状態 content-area）にならない。
// 替えるコマンドを出さない窓（ビジターの窓の郵便箱）では、その物を置かれていない物として扱う（場所の値が名指しても出さない）。
// 出している画面は、場所の値の画面。値が無いか、その画面が置かれていなければプロジェクト。プロジェクトも無ければ画面の並びの最初
import type { ReactNode } from "react"
import type { CommandId, DialogTaking, MessageKey, WidgetId } from "../../../plugin-api"
import {
  useCommandsShown,
  usePluginState,
  useSetPluginState,
  useSlotWidgetIds,
  useUiCatalog,
} from "../../../plugin-api/ui"
import type { LeftSidePanelEntry } from "../../base/ui"
import { CONTENT_AREA } from "../control-center"
import { kit } from "../kit"
import { CONTENT_AREA_TILE, CONTENT_AREAS, FOOTER_FRAMES, PROJECTS_AREA } from "../slots"
import { namesPlacedFooter } from "./frame"

type TileBase = { id: string; title: MessageKey; icon: ReactNode; command?: CommandId; useCount?: () => number }
// コンテンツエリアに出す画面（dialog があれば、ボタンは画面を替えずにそのダイアログを開く）
export type ScreenTile = TileBase & {
  kind: "screen"
  footer?: WidgetId
  dialog?: DialogTaking<undefined>
  View: () => ReactNode
}
// 左サイドパネルのエントリを開け閉めするボタン
export type PanelTile = TileBase & { kind: "panel"; entries: readonly LeftSidePanelEntry[] }
export type AreaTile = ScreenTile | PanelTile

export function useContentAreas(): {
  tiles: readonly AreaTile[]
  screens: readonly ScreenTile[]
  current: ScreenTile | undefined
  shownId: string | undefined
  show: (to: string) => void
} {
  const shownId = usePluginState(kit, CONTENT_AREA)
  const setContentArea = useSetPluginState(kit, CONTENT_AREA)
  const { widgets } = useUiCatalog()
  const footers = useSlotWidgetIds(FOOTER_FRAMES)
  // ウィジェットのビュー（画面）は、土台が結ぶときに PluginViewBoundary で包んだ物（ここでは包まない）
  const placed = useSlotWidgetIds(CONTENT_AREAS).flatMap((id): AreaTile[] => {
    const w = widgets.get(id)
    const tile = w?.[CONTENT_AREA_TILE]
    if (!w || !tile) return []
    const base = { id, title: tile.title, icon: tile.icon, command: tile.command, useCount: tile.useCount }
    if (tile.leftSidePanel) return [{ ...base, kind: "panel", entries: tile.leftSidePanel }]
    const footer = namesPlacedFooter(tile.footer, footers) ? tile.footer : undefined
    return [{ ...base, kind: "screen", footer, dialog: tile.dialog, View: w.view as () => ReactNode }]
  })
  const shown = useCommandsShown(placed.map(a => a.command))
  const tiles = placed.filter((_, i) => shown[i])
  const screens = tiles.filter((t): t is ScreenTile => t.kind === "screen")
  const current = screens.find(a => a.id === shownId) ?? screens.find(a => a.id === PROJECTS_AREA) ?? screens[0]
  // 場所の値と比べる（置かれていない画面を指してプロジェクトに落ちている間に［プロジェクト］を押せば、値もプロジェクトに直す）。画面でない物は値にしない
  const show = (to: string) => {
    if (to === shownId || !screens.some(s => s.id === to)) return
    setContentArea(to)
  }
  return { tiles, screens, current, shownId, show }
}
