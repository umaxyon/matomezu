// ステージの中での紙の見え方。
// 紙の周りに余白を取ったもの（中身）を、表示領域の中でずらして見る。ずらす量（pan）は、表示領域の左上から見た中身の左上の位置。
// 中身が表示領域に収まる向きは真ん中に置き、収まらない向きは中身の端が表示領域の内側に入らない範囲でだけずらせる
import type { Point, Size } from "./geom"

export const ZOOM_MIN = 0.3
export const ZOOM_MAX = 1.8

// 倍率を範囲に収める（有限でなければ 100%）。URL など外から来た倍率にも使う
export const zoomInRange = (zoom: number): number =>
  Number.isFinite(zoom) ? Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom)) : 1

export const MARGIN = 88 // 紙の周りの余白（px。倍率をかけない）
export const FIT_PAD = 24 // 紙を表示領域に収めるときに、紙の周りに残す表示領域の余白（px）

// 幅 w（倍率 1 の px）の物が、幅 view の表示領域に両脇へ FIT_PAD の余白を残して入る倍率（1% 単位で切り下げ、ZOOM_MIN より小さくはしない）
export const fitWidthZoom = (w: number, view: number): number =>
  Math.max(ZOOM_MIN, Math.floor(((view - 2 * FIT_PAD) / w) * 100) / 100)

export function contentSize(paper: Size, zoom: number): Size {
  return { w: paper.w * zoom + 2 * MARGIN, h: paper.h * zoom + 2 * MARGIN }
}

function clampAxis(view: number, content: number, pan: number): number {
  if (content <= view) return (view - content) / 2
  return Math.min(0, Math.max(view - content, pan))
}

export function clampPan(view: Size, content: Size, pan: Point): Point {
  return { x: clampAxis(view.w, content.w, pan.x), y: clampAxis(view.h, content.h, pan.y) }
}

// 紙の左上の位置（表示領域の左上から）
export function paperOrigin(pan: Point): Point {
  return { x: pan.x + MARGIN, y: pan.y + MARGIN }
}
