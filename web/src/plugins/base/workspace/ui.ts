// ステージの骨組み: ステージの並びを描き、ステージごとに必ず開けるスロットを開ける

import type { ReactNode } from "react"
import { defineWidget } from "../../../ui/layout"
import { FOOTER_MENU_SLOTS } from "../footer-menu/footer-menu"
import { kit } from "../kit"
import { RIGHT_SIDE_PANEL } from "../right-side-panel/slots"
import { BOOK_SCREEN } from "../window/slots"
import { FOOTER_ROW_CONTEXT } from "./footer-row-menu"
import { STAGE_BODY, STAGE_BOTTOM, STAGE_BOTTOM_LEFT, STAGE_CORNER, STAGE_SIDE, STAGE_TOP } from "./slots"
import { WorkspaceView } from "./WorkspaceView"

// ステージの中のスロットと、下の行のフッタメニューのスロット（どれも何も渡さない。置いたウィジェットは、描いている場所からステージを引く）
export const STAGE_SLOTS = [STAGE_TOP, STAGE_BOTTOM, STAGE_BOTTOM_LEFT, STAGE_CORNER, ...FOOTER_MENU_SLOTS] as const
// ステージごとに必ず開けるスロット: ステージの骨組み（ブックスクリーンのスロット BOOK_SCREEN に置き、ステージの並びを描くウィジェット）が、ステージごとに必ず開ける
export const STAGE_BASE_SLOTS = [
  STAGE_TOP,
  STAGE_SIDE,
  STAGE_BODY,
  STAGE_BOTTOM,
  STAGE_BOTTOM_LEFT,
  STAGE_CORNER,
] as const

// ステージの骨組みのウィジェット。ブックスクリーンのスロットに置き、ステージごとに必ず開けるスロットを全部開ける（view がステージごとに描く）。base の workspace の代わりを作るときもこれで作る
export const defineWorkspace = <const Id extends string>(def: { id: Id; view: () => ReactNode }) =>
  defineWidget({ id: def.id, slots: [BOOK_SCREEN], opens: STAGE_BASE_SLOTS, view: def.view })

// base の骨組みは、ステージごとに必ず開けるスロットのほかに、ステージの並びの右に右サイドパネルのスロットも開ける
export const WORKSPACE = defineWidget({
  id: kit.name("workspace"),
  slots: [BOOK_SCREEN],
  opens: [...STAGE_BASE_SLOTS, RIGHT_SIDE_PANEL],
  contextMenus: [FOOTER_ROW_CONTEXT],
  view: WorkspaceView,
})

declare module "../../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/base:footer-row-context": { book: string } // フッタ行のステージのブック（その並びを選ぶ）
  }
}
