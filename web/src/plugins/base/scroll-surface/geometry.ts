// スクロールする所の計算: 中身の座標（倍率を当てる前の中身の px）と、スクロールする所の見える所（画面の px）の行き来
import type { Point, Rect, Size } from "../../../core/geom"
import { ZOOM_MAX, ZOOM_MIN } from "../../../core/viewport"

// スクロールする所の今の並び: 中身の左上の、見える所の左上からの位置 at（スクロールした分だけ負になる）、中身の 1px が画面の何 px か scale、見える所の大きさ view
export interface SurfaceLayout {
  at: Point
  scale: number
  view: Size
}

// 見えている中身の範囲（中身の座標。中身の外は切る。見えていなければ null）。size は中身の広さ
export function seenOf(l: SurfaceLayout, size: Size): Rect | null {
  const x0 = Math.max(0, -l.at.x / l.scale)
  const y0 = Math.max(0, -l.at.y / l.scale)
  const x1 = Math.min(size.w, (l.view.w - l.at.x) / l.scale)
  const y1 = Math.min(size.h, (l.view.h - l.at.y) / l.scale)
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
}

// 中身の点 to を見える所の左上に出すのに、スクロールする量（範囲に収めるのはブラウザ）
export const scrollToShow = (l: SurfaceLayout, to: Point): Point => ({
  x: l.at.x + to.x * l.scale,
  y: l.at.y + to.y * l.scale,
})

// 倍率が変わって並びが before から after になったとき、見える所の点 at の下にあった中身の点を at に戻すのにスクロールする量
export function keepPoint(at: Point, before: SurfaceLayout, after: SurfaceLayout): Point {
  const p = { x: (at.x - before.at.x) / before.scale, y: (at.y - before.at.y) / before.scale }
  return { x: after.at.x + p.x * after.scale - at.x, y: after.at.y + p.y * after.scale - at.y }
}

// 見える所の真ん中
export const centerOf = (l: SurfaceLayout): Point => ({ x: l.view.w / 2, y: l.view.h / 2 })

// 中身の全体（広さ size）が見える所に周りへ pad の余白を残して入るステージの倍率（ZOOM_MIN～ZOOM_MAX。1% 単位）。
// zoom は今のステージの倍率（中身の 1px の画面の大きさ l.scale は、ステージの倍率に比例する）
export function fitZoomOf(zoom: number, l: SurfaceLayout, size: Size, pad: number): number {
  const want = Math.min((l.view.w - 2 * pad) / Math.max(1, size.w), (l.view.h - 2 * pad) / Math.max(1, size.h))
  const next = l.scale > 0 ? (zoom * want) / l.scale : zoom
  return Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next)) * 100) / 100
}
