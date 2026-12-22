// ステージのホイールによるバインダのページめくり: プレゼンテーションの拡張ポイント wheel: "turn-pages" の判定と、
// 紙の収まり・端の判定・一続きの回しでの 1 枚制限・移動先ページの決定（純粋な計算）

import type { CoreCatalog } from "../../../core/core-catalog"
import type { Point } from "../../../core/geom"
import type { LibraryAndBooks } from "../../../core/library"
import {
  editingBackground,
  extentOf,
  NO_PLACING,
  NOT_EDITING,
  type NOTHING_OPENED,
  type Opened,
  type Stage,
} from "../../../core/stage"
import { contentSize } from "../../../core/viewport"
import { adjacentPageId, binderPageIds, openedBinderIn } from "../pages/opened-binder"

declare module "../../../core/catalog" {
  interface PresentationExtras {
    // ステージのホイールでバインダのページをめくる（"turn-pages"）。書かなければ紙をずらす。paper: false のプレゼンテーションでは効かない
    wheel?: "turn-pages"
  }
}

// 1 枚めくりを始める縦の回し量の最小値（px。トラックパッドの微小な震えを無視する）
export const WHEEL_TURN_THRESHOLD = 4

// WheelEvent の deltaMode（0: px、1: 行、2: ページ）を px に揃える換算値
const LINE_PX = 16
const PAGE_PX = 400

// 一続きの回し（WHEEL_GAP 以内の連続イベント）で溜まった縦の回し量と、この回しでもう 1 枚めくったか
export interface WheelTurnState {
  readonly accum: number
  readonly turned: boolean
}

export const INITIAL_WHEEL_TURN: WheelTurnState = { accum: 0, turned: false }

// ページのタイプ type が、ステージのホイールでバインダのページをめくるか
export function wheelTurnsPages(catalog: CoreCatalog, type: string): boolean {
  const def = catalog.pageTypes.get(type)
  if (!def || def.grouping !== "binder") return false
  const presentation = catalog.presentations.get(def.presentation)
  return presentation !== undefined && presentation.paper !== false && presentation.wheel === "turn-pages"
}

// ステージ stage で今ホイールによるページめくりが効く状態か（印刷プレビュー・背景編集・その場の編集・配置中・ドラッグ中は効かせない）
export function stageWheelTurnsPages(
  catalog: CoreCatalog,
  from: LibraryAndBooks,
  stage: Pick<Stage, "opened" | "mode" | "edits" | "editing" | "placing">,
  dragging: boolean,
): boolean {
  if (
    dragging ||
    stage.mode.kind !== "edit" ||
    editingBackground(stage) ||
    stage.editing !== NOT_EDITING ||
    stage.placing !== NO_PLACING
  )
    return false
  const binder = openedBinderIn(from, stage.opened)
  return binder !== null && wheelTurnsPages(catalog, binder.pageType)
}

// WheelEvent の回した量 delta を deltaMode に応じて px に直す
export function wheelPixels(delta: number, mode: number): number {
  if (mode === 1) return delta * LINE_PX
  if (mode === 2) return delta * PAGE_PX
  return delta
}

// 縦の回しか（横の回しや Shift+ホイールは false）
export const isVerticalWheel = (dx: number, dy: number): boolean => Math.abs(dy) > Math.abs(dx)

// 紙そのものの高さが表示領域からはみ出ていて、向き dy へまだ紙をずらせるか（余白 MARGIN だけの余裕ではずらさない）
export function canStagePanVertically(
  stage: Pick<Stage, "opened" | "mode" | "view" | "zoom" | "pan">,
  dy: number,
): boolean {
  if (dy === 0) return false
  const paper = extentOf(stage)
  const view = stage.view
  if (!paper || !view || paper.h * stage.zoom <= view.h) return false
  const content = contentSize(paper, stage.zoom)
  const scroll = Math.max(0, -stage.pan.y)
  if (dy < 0) return scroll > 0
  return Math.ceil(scroll) < content.h - view.h
}

// 中のスクロールが受けないときに、ステージが紙をずらす（"stage"）かページをめくる（"turn"）か
export function stageWheelFallback(
  stage: Pick<Stage, "opened" | "mode" | "view" | "zoom" | "pan">,
  dx: number,
  dy: number,
  turnsPages: boolean,
): "stage" | "turn" {
  if (!turnsPages || !isVerticalWheel(dx, dy)) return "stage"
  return canStagePanVertically(stage, dy) ? "stage" : "turn"
}

const negate = (n: number): number => (n === 0 ? 0 : -n)

// ステージが紙をずらすときの移動量（turnsPages の間は、紙そのものが収まっている軸は余白分でずらさない）
export function stageWheelPan(
  stage: Pick<Stage, "opened" | "mode" | "view" | "zoom">,
  dx: number,
  dy: number,
  turnsPages: boolean,
): Point {
  if (!turnsPages) return { x: negate(dx), y: negate(dy) }
  const paper = extentOf(stage)
  const view = stage.view
  if (!paper || !view) return { x: 0, y: 0 }
  return {
    x: paper.w * stage.zoom > view.w ? negate(dx) : 0,
    y: paper.h * stage.zoom > view.h ? negate(dy) : 0,
  }
}

// 一続きの回しでのページめくりを 1 イベント分進める（1 回の一続きで最大 1 枚。dir は 1 で次、-1 で前、0 でめくらない）
export function stepWheelTurn(
  state: WheelTurnState,
  dyPx: number,
): { readonly state: WheelTurnState; readonly dir: -1 | 0 | 1 } {
  if (state.turned || dyPx === 0) return { state, dir: 0 }
  const accum = state.accum + dyPx
  if (Math.abs(accum) < WHEEL_TURN_THRESHOLD) return { state: { accum, turned: false }, dir: 0 }
  return { state: { accum, turned: true }, dir: accum > 0 ? 1 : -1 }
}

// ホイールめくりで開く先のページ（ブック内・ブック外のバインダは page、参照エントリは reference と chosen。端なら null）
export type WheelTurnTarget =
  | { readonly kind: "page"; readonly page: string }
  | { readonly kind: "reference"; readonly reference: string; readonly chosen: string }

export function wheelTurnTarget(
  from: LibraryAndBooks,
  opened: Opened | typeof NOTHING_OPENED,
  dir: 1 | -1,
): WheelTurnTarget | null {
  const binder = openedBinderIn(from, opened)
  if (!binder) return null
  const next = adjacentPageId(binderPageIds(binder), binder.current, dir)
  if (next === null) return null
  return binder.kind === "reference"
    ? { kind: "reference", reference: binder.reference, chosen: next }
    : { kind: "page", page: next }
}
