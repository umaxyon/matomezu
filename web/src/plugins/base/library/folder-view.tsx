// システムフォルダの中身の代わりに出すビュー: 書庫の画面でシステムフォルダを開くと、そのフォルダを名乗るウィジェット（スロット SYSTEM_FOLDER_VIEW。forKind にシステムフォルダの印）があれば、
// フォルダの中身の一覧の代わりにそれを描く。名乗れるのは、物を置かせない印（holdsNothing）のあるシステムフォルダだけ（中に物が在っても見えなくなるため。違えば台帳アセンブルで E141 の error）
import type { ReactNode } from "react"
import type { NO_CONTENT, Shown } from "../../../core/annotation"
import type { SlotId } from "../../../core/catalog"
import type { CoreCatalog } from "../../../core/core-catalog"
import { NO_STATE } from "../../../core/def/plugin-state"
import { problem } from "../../../core/errors"
import { defineWidget } from "../../../ui/layout"
import type { UiCatalogCheckDef } from "../../../ui/plugin"
import { usePluginState } from "../../../ui/plugin-state-hooks"
import { useSlotWidgetIds } from "../../../ui/Slot"
import { useCatalog, useUiCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { type PlaceInSlot, placeIn } from "../utils/place-in"
import { checkedShown } from "../utils/shown"
import { LIBRARY_PICKED } from "./state"

export const SYSTEM_FOLDER_VIEW = kit.name("system-folder-view")

// ビューが今見せている鳥レンジ表示対象: 選んでいる行の id picked（無ければ NO_PICKED）から答える。フォルダの全部を見せているなら、開いているフォルダ opened を返す
export type SystemFolderContent = (picked: string, ctx: { catalog: CoreCatalog; opened: Shown }) => Shown

// システムフォルダ folder の中身の代わりに出すビューのウィジェット（folder の持ち主のプラグインだけが書ける。opens はビューが開けるスロット。追加プラグインは、既定の UI マッピングに置く所を place に書く）。
// フォルダの中の一部だけを見せることのあるビューは、content で今の鳥レンジ表示対象を答える（書かなければ、開いているフォルダ）
export const defineSystemFolderView = <const Id extends string>(def: {
  id: Id
  folder: string
  opens?: readonly SlotId[]
  place?: PlaceInSlot
  content?: SystemFolderContent
  view: () => ReactNode
}) =>
  defineWidget({
    id: def.id,
    slots: [SYSTEM_FOLDER_VIEW],
    ...(def.place ? { place: placeIn(SYSTEM_FOLDER_VIEW, def.place) } : {}),
    forKind: def.folder,
    ...(def.opens ? { opens: def.opens } : {}),
    ...(def.content ? { systemFolderContent: def.content } : {}),
    view: def.view,
  })

// 書庫の画面で何も選んでいない印（useSystemFolderPicked）
export const NO_PICKED = "no-picked"

// システムフォルダのビューが、描いている書庫の画面で選んでいる行の id を読む（ツリー・書庫の検索で選んだ、映す行（shown-row-defs.ts）など。選んでいなければ NO_PICKED）
export function useSystemFolderPicked(): string {
  const picked = usePluginState(kit, LIBRARY_PICKED)
  return picked === NO_STATE ? NO_PICKED : picked
}

// システムフォルダ folder の中身の代わりに出しているビュー（useKindView の選ぶ物）が、今見せている鳥レンジ表示対象（content を書かないビューなら、開いているフォルダ opened）
export function useSystemFolderShown(folder: string, opened: Shown): Shown | typeof NO_CONTENT {
  const picked = useSystemFolderPicked()
  const ids = useSlotWidgetIds(SYSTEM_FOLDER_VIEW)
  const { widgets } = useUiCatalog()
  const catalog = useCatalog().core
  const view = ids.map(id => widgets.get(id)).find(w => w?.forKind === folder)
  if (!view?.systemFolderContent) return opened
  return checkedShown("widget", view.id, view.systemFolderContent(picked, { catalog, opened }))
}

export const SYSTEM_FOLDER_VIEW_CHECK: UiCatalogCheckDef = (plugins, ui) => {
  const holds = new Set(
    plugins.flatMap(p => (p.systemFolders ?? []).flatMap(f => (f.holdsNothing === true ? [f.id] : []))),
  )
  return [...ui.widgets.values()].flatMap(w =>
    w.slots.includes(SYSTEM_FOLDER_VIEW) && w.forKind !== undefined && !holds.has(w.forKind)
      ? [problem("E141", { id: w.id, folder: w.forKind })]
      : [],
  )
}
