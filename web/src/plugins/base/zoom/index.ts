// 拡大縮小: ステージの倍率は ZOOM_MIN～ZOOM_MAX の無段階（1% 単位）。拡大・縮小のコマンドは BUTTON_STEP の倍数へ 1 つずつ動き、
// ホイールの拡大縮小のコマンドは、回した量に合わせて倍率をかける（wheelZoom。ステージの Ctrl+ホイールは stage/StageView.tsx が、
// 拡大縮小の帯の上のホイールは ZoomBar が、回した量と位置をそのまま渡す）。
// 拡大・縮小は、表示領域の中の点 at の下の紙の点を動かさない（null なら表示領域の真ん中。Ctrl+ホイールはポインタの下を渡す）。
// 開いたときの見え方（倍率 100%・初めの位置。中身の載った印刷区画の左上が表示領域の左上）に戻すコマンド（キーの既定は Home）と、ページの紙全体を表示領域に収めるコマンド（ZOOM_MIN より小さくはしない）。
// スクロールする所で描くページ（base/scroll-surface）では、ずらす量を使わず倍率だけを変え、当て所を保つのはビューがする（見せる所はプラグイン状態でビューに頼む）。戻すは倍率 1 で中身の左上を出し、
// 収めるは中身の全体が入る倍率（ZOOM_MIN より小さくはしない）で中身の左上を出す（入らなければ上の端から見せる）

import { NO_STATE } from "../../../core/def/plugin-state"
import type { Point, Size } from "../../../core/geom"
import { extentOf, NO_PAPER, paperOf, type Stage } from "../../../core/stage"
import { panBy, resetView, zoomTo } from "../../../core/stage-pan-zoom"
import { MARGIN, ZOOM_MAX, ZOOM_MIN, zoomInRange } from "../../../core/viewport"
import type { BoundPlaceActions } from "../../../store/actions"
import { type CommandContext, calledStageOf } from "../../../store/commands/def"
import { kit } from "../kit"
import { fitSurface, resetSurface, SURFACE_SEEN, scrollSurfaceOf } from "../scroll-surface"

export { ZOOM_MAX, ZOOM_MIN }

const BUTTON_STEP = 0.1 // 拡大・縮小のボタンで動く倍率
const WHEEL_RATE = 0.0015 // Ctrl+ホイールで、回した量 1 あたりにかける倍率の指数
const FIT_PAD = 24 // 全体を収めるときに、紙の周りに残す表示領域の余白（px）

// 倍率を範囲に収め、1% 単位にする
const clampZoom = (zoom: number): number => Math.round(zoomInRange(zoom) * 100) / 100

// 倍率 zoom から、dir（1 で大きく、-1 で小さく）の向きの次の BUTTON_STEP の倍数（範囲の端ではそのまま）
export function stepZoom(zoom: number, dir: 1 | -1): number {
  const steps = Math.round(zoom * 1000) / (BUTTON_STEP * 1000)
  const next = dir > 0 ? Math.floor(steps) + 1 : Math.ceil(steps) - 1
  return clampZoom(next * BUTTON_STEP)
}

// Ctrl+ホイールで回した量 delta（下へ回すと正）をかけた倍率
export const wheelZoom = (zoom: number, delta: number): number => clampZoom(zoom * Math.exp(-delta * WHEEL_RATE))

// 大きさ size（倍率 1 の px）の物が、表示領域 view に周りへ pad の余白を残して入る倍率（ZOOM_MIN～max。1% 単位）
const fitZoom = (size: Size, view: Size, pad: number, max = ZOOM_MAX): number =>
  Math.round(
    Math.min(max, Math.max(ZOOM_MIN, Math.min((view.w - 2 * pad) / size.w, (view.h - 2 * pad) / size.h))) * 100,
  ) / 100

// スクロールする所で描いているか（印刷プレビューの間は、並べた印刷区画を描くので違う）
const onSurface = (ctx: CommandContext): boolean =>
  ctx.stage.mode !== "print-preview" &&
  scrollSurfaceOf(ctx.catalog, ctx.stage.opened, ctx.pluginState(SURFACE_SEEN) !== NO_STATE)

// 倍率を変えられるステージか: 紙を置いているか、印刷プレビューの間（紙を置かないプレゼンテーションのページでも、並べた印刷区画をずらし、倍率を変える）か、
// スクロールする所で描いているか
const zoomable = (ctx: CommandContext): boolean =>
  paperOf(ctx.stage) !== NO_PAPER || ctx.stage.mode === "print-preview" || onSurface(ctx)

// ページの紙全体（可変ページは、プレゼンテーションが知らせた広さ全体。印刷プレビューは並べた印刷区画の全体）を表示領域に収めた見え方: 収まる倍率（ZOOM_MIN～ZOOM_MAX）にして、紙を真ん中に置く。紙か表示領域が無ければそのまま
export function fitView(stage: Stage): Stage {
  const paper = extentOf(stage)
  const view = stage.view
  if (!paper || !view) return stage
  const zoom = fitZoom(paper, view, FIT_PAD)
  const zoomed = zoomTo(stage, zoom)
  const pan = { x: view.w / 2 - MARGIN - (paper.w * zoom) / 2, y: view.h / 2 - MARGIN - (paper.h * zoom) / 2 }
  return panBy(zoomed, pan.x - zoomed.pan.x, pan.y - zoomed.pan.y)
}

// 描く広さの片方の辺 side（width は幅、height は高さ）を表示領域に収めた見え方: その辺が周りに FIT_PAD の余白を残して入る倍率（ZOOM_MIN～ZOOM_MAX）にして、
// その向きは真ん中に、もう片方の向きは始め（左か上）を余白の所に置く（印刷プレビューの、並べる向きと交わる向きに合わせる）。広さか表示領域が無ければそのまま
export function fitSideView(stage: Stage, side: "width" | "height"): Stage {
  const area = extentOf(stage)
  const view = stage.view
  if (!area || !view) return stage
  const k = side === "width" ? "w" : "h"
  const zoom = clampZoom((view[k] - 2 * FIT_PAD) / area[k])
  const zoomed = zoomTo(stage, zoom)
  const centered = { x: view.w / 2 - MARGIN - (area.w * zoom) / 2, y: view.h / 2 - MARGIN - (area.h * zoom) / 2 }
  const start = FIT_PAD - MARGIN
  const pan = side === "width" ? { x: centered.x, y: start } : { x: start, y: centered.y }
  return panBy(zoomed, pan.x - zoomed.pan.x, pan.y - zoomed.pan.y)
}

// ステージの見え方（倍率とずらす量）
export type ViewAt = Pick<Stage, "zoom" | "pan">

// コマンドが、呼ばれたステージ stage を見え方 target（倍率とずらす量）へ移す: 倍率を変えてから（ずらす量はストアと同じ zoomTo で決まる）、
// target のずらす量との差だけずらす（操作 a は、呼ばれたステージに向けた形）
export function moveHere(a: Pick<BoundPlaceActions, "zoomStage" | "panStageBy">, stage: Stage, target: ViewAt): void {
  const zoomed = zoomTo(stage, target.zoom)
  a.zoomStage(target.zoom)
  a.panStageBy(target.pan.x - zoomed.pan.x, target.pan.y - zoomed.pan.y)
}

export const ZOOM_IN = kit.defineCommand({
  id: "zoom-in",
  shownToVisitors: true,
  title: "Zoom in",
  run: (ctx, a, at: Point | null) => a.zoomStage(stepZoom(ctx.stage.zoom, 1), at ?? undefined),
  when: zoomable,
  enabled: ctx => stepZoom(ctx.stage.zoom, 1) !== ctx.stage.zoom,
})

export const ZOOM_OUT = kit.defineCommand({
  id: "zoom-out",
  shownToVisitors: true,
  title: "Zoom out",
  run: (ctx, a, at: Point | null) => a.zoomStage(stepZoom(ctx.stage.zoom, -1), at ?? undefined),
  when: zoomable,
  enabled: ctx => stepZoom(ctx.stage.zoom, -1) !== ctx.stage.zoom,
})

// ホイールの拡大縮小: 回した量 delta（下へ回すと正）に合わせて倍率をかける。表示領域の中の点 at（無ければ真ん中）の下の紙の点は動かさない
export const ZOOM_WHEEL = kit.defineCommand({
  id: "zoom-wheel",
  shownToVisitors: true,
  title: "Zoom",
  run: (ctx, a, wheel: { delta: number; at?: Point }) => a.zoomStage(wheelZoom(ctx.stage.zoom, wheel.delta), wheel.at),
  when: zoomable,
})

// 開いたときの見え方に戻す（もうその見え方なら押せない）
export const ZOOM_RESET = kit.defineCommand({
  id: "zoom-reset",
  shownToVisitors: true,
  title: "Reset view",
  run: (ctx, a) => {
    if (onSurface(ctx)) resetSurface(ctx, a)
    else a.resetStageView()
  },
  when: zoomable,
  // スクロールする所では、スクロールの位置を見ないので、いつも押せる
  enabled: ctx => {
    const stage = calledStageOf(ctx)
    return stage !== undefined && (onSurface(ctx) || resetView(stage) !== stage)
  },
})

// ページの紙全体を表示領域に収める（もう収めた見え方なら押せない）
export const ZOOM_FIT = kit.defineCommand({
  id: "zoom-fit",
  shownToVisitors: true,
  title: "Fit the page",
  run: (ctx, a) => {
    const stage = calledStageOf(ctx)
    if (!stage) return
    if (onSurface(ctx)) fitSurface(ctx, a)
    else moveHere(a, stage, fitView(stage))
  },
  when: zoomable,
  // スクロールする所では、スクロールの位置を見ないので、いつも押せる
  enabled: ctx => {
    const stage = calledStageOf(ctx)
    return stage !== undefined && (onSurface(ctx) || fitView(stage) !== stage)
  },
})

export const ZOOM_KEYS = [kit.defineKey({ id: "zoom-reset-home", key: "Home", command: ZOOM_RESET.id, scope: "stage" })]
