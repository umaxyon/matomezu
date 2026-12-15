// フッタメニューに置く地図（ミニマップと拡大縮小）・画面の分割・履歴（元に戻す・やり直す）・ステージのメニュー（stage-menu）・コントロールセンターのボタンのウィジェット。
// フッタメニューそのもの（スロットを並べて上げ下げする所）は、ブック名のウィジェット（book-name）が開く
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { STAGE_SLOTS } from "../workspace/ui"
import { ControlCenterButton } from "./ControlCenterButton"
import { FooterMenuMinimap } from "./FooterMenuMinimap"
import { HistoryButtons } from "./HistoryButtons"
import { STAGE_MENU } from "./menu"
import { StageMenuButtons } from "./StageMenuButtons"
import { StageSplitButton } from "./StageSplitButton"

export const FOOTER_MENU_MINIMAP = defineWidget({
  id: kit.name("footer-menu-minimap"),
  title: kit.message("Minimap"),
  slots: STAGE_SLOTS,
  view: FooterMenuMinimap,
})

export const STAGE_MENU_BUTTONS = defineWidget({
  id: kit.name("stage-menu-buttons"),
  title: kit.message("Stage menu"),
  slots: STAGE_SLOTS,
  menus: [STAGE_MENU],
  view: StageMenuButtons,
})

export const HISTORY_BUTTONS = defineWidget({
  id: kit.name("history-buttons"),
  title: kit.message("Undo and redo"),
  slots: STAGE_SLOTS,
  view: HistoryButtons,
})

export const STAGE_SPLIT_BUTTON = defineWidget({
  id: kit.name("stage-split-button"),
  title: kit.message("Split screen"),
  slots: STAGE_SLOTS,
  view: StageSplitButton,
})

// いつも出す物: 設定（パーツポジションを戻す画面）へ行く道
export const CONTROL_CENTER_BUTTON = defineWidget({
  id: kit.name("control-center-button"),
  title: kit.message("Control center"),
  alwaysShown: true,
  slots: STAGE_SLOTS,
  view: ControlCenterButton,
})
