// システムフォルダの中身の代わりに出すビュー: 書庫の画面でシステムフォルダを開くと、そのフォルダを名乗るウィジェット（スロット SYSTEM_FOLDER_VIEW。forKind にシステムフォルダの印）があれば、
// フォルダの中身の一覧の代わりにそれを描く。名乗れるのは、物を置かせない印（holdsNothing）のあるシステムフォルダだけ（中に物が在っても見えなくなるため。違えば台帳アセンブルで E141 の error）
import type { ReactNode } from "react"
import type { SlotId } from "../../../core/catalog"
import { NO_STATE } from "../../../core/def/plugin-state"
import { problem } from "../../../core/errors"
import { defineWidget } from "../../../ui/layout"
import type { UiCatalogCheckDef } from "../../../ui/plugin"
import { usePluginState } from "../../../ui/plugin-state-hooks"
import { kit } from "../kit"
import { type PlaceInSlot, placeIn } from "../utils/place-in"
import { LIBRARY_PICKED } from "./state"

export const SYSTEM_FOLDER_VIEW = kit.name("system-folder-view")

// システムフォルダ folder の中身の代わりに出すビューのウィジェット（folder の持ち主のプラグインだけが書ける。opens はビューが開けるスロット。追加プラグインは、既定の UI マッピングに置く所を place に書く）
export const defineSystemFolderView = <const Id extends string>(def: {
  id: Id
  folder: string
  opens?: readonly SlotId[]
  place?: PlaceInSlot
  view: () => ReactNode
}) =>
  defineWidget({
    id: def.id,
    slots: [SYSTEM_FOLDER_VIEW],
    ...(def.place ? { place: placeIn(SYSTEM_FOLDER_VIEW, def.place) } : {}),
    forKind: def.folder,
    ...(def.opens ? { opens: def.opens } : {}),
    view: def.view,
  })

// 書庫の画面で何も選んでいない印（useSystemFolderPicked）
export const NO_PICKED = "no-picked"

// システムフォルダのビューが、描いている書庫の画面で選んでいる行の id を読む（ツリー・書庫の検索で選んだ、映すレコードの行（shown-records.ts）など。選んでいなければ NO_PICKED）
export function useSystemFolderPicked(): string {
  const picked = usePluginState(kit, LIBRARY_PICKED)
  return picked === NO_STATE ? NO_PICKED : picked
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

// shownRows が名指す開く・消すコマンド（名指したときだけ）は、名乗ったプラグインの、スクリーンから呼ぶコマンド（onScreen を持つステージのコマンドも数える。でなければ E145）。書庫の行を開くのはビジターの窓にもあるので、開くコマンドはビジターに見せる物（でなければ E146）
export const SHOWN_ROWS_COMMANDS_CHECK: UiCatalogCheckDef = plugins =>
  plugins.flatMap(p => {
    const own = new Map((p.commands ?? []).map(c => [c.id, c]))
    return (p.systemFolders ?? []).flatMap(f => {
      const def = f.shownRows
      if (def === undefined) return []
      const named = [def.open, def.remove].filter(id => id !== undefined)
      // スクリーンから呼ぶコマンドと、スクリーンで呼ばれたときの定義（onScreen）を持つコマンド
      const onScreen = (id: string) => {
        const c = own.get(id)
        return c !== undefined && (c.from === "screen" || c.onScreen !== undefined)
      }
      const wrong = named.filter(id => !onScreen(id))
      if (wrong.length > 0) return wrong.map(command => problem("E145", { id: f.id, command }))
      if (def.open === undefined || own.get(def.open)?.shownToVisitors === true) return []
      return [problem("E146", { id: f.id, command: def.open })]
    })
  })
