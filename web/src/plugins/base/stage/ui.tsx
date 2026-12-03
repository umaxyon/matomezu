// ステージの見た目: ブックの中身を描く枠とレイヤー（紙の面・印刷区画の区切り・プレゼンテーションのビュー・参照エントリの指す先・スタンド）、閉じるボタン、ステージのコマンドのアイコン
import { defineWidget } from "../../../ui/layout"
import { CORNER_STATUSES } from "../corner-status/corner"
import { kit } from "../kit"
import { REFERENCE_CONTEXT } from "../page-tabs"
import { SHEET_LAYERS } from "../print-preview/slots"
import { ReferenceLayer } from "../references/ReferenceLayer"
import { StandLayer } from "../stand/anchors"
import { VisitorChip } from "../visitor/VisitorMarks"
import { SCREEN_LAYERS } from "../window/slots"
import { STAGE_BODY } from "../workspace/slots"
import { STAGE_SLOTS } from "../workspace/ui"
import { BackgroundBand, BackgroundButton, BackgroundPrintControl } from "./BackgroundParts"
import { FooterCloseButton, FooterWidenButton } from "./FooterButtons"
import { STAGE_ICONS } from "./icons"
import { BookContentLayer, PaperLayer, PrintAreaLayer } from "./layers"
import { PrintAreaToggle } from "./PrintAreaToggle"
import { StageView } from "./StageView"
import { BOOK_LAYERS } from "./slots"

export const BOOK_VIEW = defineWidget({
  id: kit.name("book-view"),
  slots: [STAGE_BODY],
  opens: [BOOK_LAYERS, SHEET_LAYERS, CORNER_STATUSES], // 印刷プレビューと刷る物は、このステージのビューが描く
  view: StageView,
})
export const PAPER_LAYER = defineWidget({ id: kit.name("paper-layer"), slots: [BOOK_LAYERS], view: PaperLayer })
export const PRINT_AREA_LAYER = defineWidget({
  id: kit.name("print-area-layer"),
  slots: [BOOK_LAYERS],
  view: PrintAreaLayer,
})
export const BOOK_CONTENT = defineWidget({ id: kit.name("book-content"), slots: [BOOK_LAYERS], view: BookContentLayer })
// 開いた参照エントリの指す先を、見るだけで描くレイヤー
export const REFERENCE_LAYER = defineWidget({
  id: kit.name("reference-layer"),
  slots: [BOOK_LAYERS],
  view: ReferenceLayer,
  contextMenus: [REFERENCE_CONTEXT],
})
export const STAND_LAYER = defineWidget({
  id: kit.name("stand-layer"),
  slots: [BOOK_LAYERS, SCREEN_LAYERS],
  view: StandLayer,
})
export const PRINT_AREA_TOGGLE = defineWidget({
  id: kit.name("print-area-toggle"),
  slots: STAGE_SLOTS,
  view: PrintAreaToggle,
})
export const BACKGROUND_BAND = defineWidget({
  id: kit.name("background-band"),
  slots: [BOOK_LAYERS],
  view: BackgroundBand,
})
export const BACKGROUND_BUTTON = defineWidget({
  id: kit.name("background-button"),
  slots: STAGE_SLOTS,
  view: BackgroundButton,
})
export const BACKGROUND_PRINT_CONTROL = defineWidget({
  id: kit.name("background-print-control"),
  slots: STAGE_SLOTS,
  view: BackgroundPrintControl,
})
export const FOOTER_CLOSE_BUTTON = defineWidget({
  id: kit.name("footer-close-button"),
  slots: STAGE_SLOTS,
  view: FooterCloseButton,
})
// ビジターの窓の札（利用者の窓では何も描かない）
export const VISITOR_CHIP = defineWidget({
  id: kit.name("visitor-chip"),
  slots: STAGE_SLOTS,
  view: VisitorChip,
})
export const FOOTER_WIDEN_BUTTON = defineWidget({
  id: kit.name("footer-widen-button"),
  slots: STAGE_SLOTS,
  view: FooterWidenButton,
})

export { STAGE_ICONS }
