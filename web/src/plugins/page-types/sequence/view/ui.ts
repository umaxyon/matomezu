// シーケンス図のビュー: 画面の上の右クリックで紙のメニュー、編集の道具の間にライフライン・シーケンスステップの右クリックでそのメニューを開く
import type { PresentationViewDef } from "../../../../plugin-api/ui"
import { LIFELINE_CONTEXT, SEQUENCE_CONTEXT, STEP_CONTEXT } from "../sequence"
import { SequenceSheet } from "./SequenceSheet"
import { SequenceView } from "./SequenceView"

export const SEQUENCE_VIEW = {
  view: SequenceView,
  printSheet: SequenceSheet,
  contextMenus: [SEQUENCE_CONTEXT, LIFELINE_CONTEXT, STEP_CONTEXT],
} as const satisfies PresentationViewDef

export { FrameTools } from "./FrameTools"
