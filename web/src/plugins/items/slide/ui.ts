// 描画シェイプの見た目: アイテムごとのビューとアイコン
import type { Point } from "../../../plugin-api"
import { definePluginUi, defineWidget } from "../../../plugin-api/ui"
import { MENU_ICONS } from "../../base/ui"
import { SLIDE_PLUGIN } from "."
import { SLIDE_PASTE_AT } from "./commands"
import {
  BLOCK_ARROW_ICON,
  CALLOUT_ICON,
  CURVE_ICON,
  ELLIPSE_ICON,
  FREE_LINE_ICON,
  PATTERN_ICON,
  RECTANGLE_ICON,
  STRAIGHT_LINE_ICON,
  TEXT_FRAME_ICON,
} from "./icons"
import { kit } from "./kit"
import { PatternView } from "./PatternView"
import {
  BlockArrowView,
  CalloutView,
  CurveView,
  EllipseView,
  FreeLineView,
  RectangleView,
  StraightLineView,
  TextFrameView,
} from "./SlideItemViews"
import { SLIDE_CONTEXT, SLIDE_ITEM_CONTEXT } from "./scope"
import {
  BLOCK_ARROW,
  CALLOUT,
  CURVE,
  ELLIPSE,
  FREE_LINE,
  PATTERN_SHAPE,
  RECTANGLE,
  STRAIGHT_LINE,
  TEXT_FRAME,
} from "./slide"
import { SlideLayer, SlideSheet } from "./view/ui"

// slide のレイヤー: ページのタイプが slide を選んでいるブックで、描画シェイプを描いて操作を受ける
const SLIDE_LAYER = defineWidget({
  id: kit.name("slide-layer"),
  slots: ["@matomezu/base:book-layers"],
  contextMenus: [SLIDE_CONTEXT, SLIDE_ITEM_CONTEXT],
  view: SlideLayer,
})

// slide の印刷区画のレイヤー: ページの slide のアイテムを、ブックの中身の下に見るだけで描く（印刷プレビュー・印刷・ページ一覧のサムネイル）
const SLIDE_SHEET = defineWidget({
  id: kit.name("slide-sheet"),
  slots: ["@matomezu/base:sheet-layers"],
  view: SlideSheet,
})

export const SLIDE_UI = definePluginUi(SLIDE_PLUGIN, {
  // 利用者がパーツポジションで項目を隠せる右クリックのメニュー
  contextMenus: [
    { id: kit.name("slide-context"), title: kit.message("Right-click: slide"), kind: "page" },
    { id: kit.name("item-context"), title: kit.message("Right-click: slide item") },
  ],
  items: {
    [TEXT_FRAME.id]: { view: TextFrameView, icon: TEXT_FRAME_ICON },
    [CALLOUT.id]: { view: CalloutView, icon: CALLOUT_ICON },
    [FREE_LINE.id]: { view: FreeLineView, icon: FREE_LINE_ICON },
    [CURVE.id]: { view: CurveView, icon: CURVE_ICON },
    [STRAIGHT_LINE.id]: { view: StraightLineView, icon: STRAIGHT_LINE_ICON },
    [ELLIPSE.id]: { view: EllipseView, icon: ELLIPSE_ICON },
    [RECTANGLE.id]: { view: RectangleView, icon: RECTANGLE_ICON },
    [BLOCK_ARROW.id]: { view: BlockArrowView, icon: BLOCK_ARROW_ICON },
    [PATTERN_SHAPE.id]: { view: PatternView, icon: PATTERN_ICON },
  },
  widgets: [SLIDE_LAYER, SLIDE_SHEET],
  commandIcons: {
    [SLIDE_PASTE_AT.id]: MENU_ICONS.paste,
    [kit.name("slide-edit")]: MENU_ICONS.settings,
    [kit.name("slide-cut")]: MENU_ICONS.cut,
    [kit.name("slide-copy")]: MENU_ICONS.copy,
    [kit.name("slide-duplicate")]: MENU_ICONS.duplicate,
    [kit.name("slide-to-front")]: MENU_ICONS.toFront,
    [kit.name("slide-forward")]: MENU_ICONS.forward,
    [kit.name("slide-backward")]: MENU_ICONS.backward,
    [kit.name("slide-to-back")]: MENU_ICONS.toBack,
    [kit.name("slide-delete")]: MENU_ICONS.delete,
  },
})

declare module "../../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/slide:item-context": { item: string; pointer?: Point } // 描画シェイプ（右クリックしたアイテムの id と、右クリックした所。表示領域の左上から）
    "@matomezu/slide:slide-context": { pointer?: Point } // slide の空き所（右クリックした所。表示領域の左上から）
  }
  interface WidgetTable {
    "@matomezu/slide:slide-layer": typeof SLIDE_LAYER
    "@matomezu/slide:slide-sheet": typeof SLIDE_SHEET
  }
}
