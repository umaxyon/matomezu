// 横断検索の見た目: モードを名乗る関数、タブ、base が名乗る「全文」のモード（当たりの開き方は、レコードの開き方。record-open/ui）

import type { ReactNode } from "react"
import type { MessageKey } from "../../../core/i18n/i18n"
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { defineLeftSidePanelTab, opensOf } from "../left-side-panel/ui"
import { type PlaceInSlot, placeIn } from "../utils/place-in"
import { FullTextMode } from "./FullTextMode"
import { WIDE_SEARCH_MODES, type WideSearchModeProps } from "./slots"
import { WIDE_SEARCH_TAB_ID } from "./tab-id"
import { WideSearchPanel } from "./WideSearchPanel"

// 横断検索のモード（スロット wide-search-modes に置く）。title は切り替えに出す名前（文言の鍵）。
// view は、入力の文字を受けて、入力の下のパネルを描く。place は、追加プラグインが既定の UI マッピングに足してほしいとき（true なら末尾）
export const defineWideSearchMode = <const Id extends string>(def: {
  id: Id
  title: MessageKey
  place?: PlaceInSlot
  view: (props: WideSearchModeProps) => ReactNode
}) =>
  defineWidget({
    id: def.id,
    slots: [WIDE_SEARCH_MODES],
    ...(def.place ? { place: placeIn(WIDE_SEARCH_MODES, def.place) } : {}),
    wideSearchMode: { title: def.title },
    view: def.view,
  })

// 全文: 文字列だけで、ホストの探せる種類の全部を探す
export const FULL_TEXT_MODE = defineWideSearchMode({
  id: kit.name("wide-search-full-text"),
  title: kit.message("Full text"),
  view: FullTextMode,
})

// 横断検索のタブ（左サイドパネル）: 入力・モードの切り替え・選んだモードのパネル。モードのスロットを開ける
export const WIDE_SEARCH_TAB = defineLeftSidePanelTab<typeof WIDE_SEARCH_TAB_ID>({
  id: WIDE_SEARCH_TAB_ID,
  title: kit.message("Wide search"),
  opens: [WIDE_SEARCH_MODES],
  view: WideSearchPanel,
})

// 横断検索のタブを開く側（コントロールセンターの横断検索のボタン wide-search-tile）が名乗る opens
export const WIDE_SEARCH_OPENS = opensOf(WIDE_SEARCH_TAB)

export { useWideSearch, useWideSearchPanel, WIDE_SEARCH_LIMIT_MAX } from "./hooks"
export { WIDE_SEARCH_MODES, type WideSearchModeProps } from "./slots"
