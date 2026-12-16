// ストーリーの地図の描き方の寸法と計算（倍率 1 の面の上の px）: 目の大きさ・倍率の範囲・全体を見せる倍率と位置・ストーリーカードの置き場・点のある目・引いている途中の線の出る所・矢印の道筋
import { type ArrowShape, type Cell, STORY_MAP_COLUMNS, STORY_MAP_ROWS } from "./story-map"

export const CELL_W = 180 // 目の幅
export const CELL_H = 100 // 目の高さ
export const CARD_W = 148 // ストーリーカードの幅（目の真ん中に置く）
export const CARD_H = 66 // ストーリーカードの高さ
export const FACE_W = CELL_W * STORY_MAP_COLUMNS
export const FACE_H = CELL_H * STORY_MAP_ROWS

// 倍率の範囲（倍率は窓の中だけ）と、全体を見せるときの刻み。ボタンとホイールでは無段階（1% 単位）
export const ZOOM_MIN = 0.5
export const ZOOM_MAX = 1.5
const ZOOM_STEP = 0.1
export const clampZoom = (zoom: number): number => Math.round(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom)) * 100) / 100

// 右の枠の幅: はじめの幅と、境目のドラッグで変えられる範囲（地図の側にも最小の幅を残す）。at は並べた枠の左から境目まで、length は並べた枠の幅
export const SIDE_W = 340
const SIDE_MIN = 260
const MAP_MIN = 240
export const sideWidthAt = (at: number, length: number): number =>
  Math.round(Math.max(SIDE_MIN, Math.min(length - MAP_MIN, length - at)))

// 全体を見せる: 目 cells（ストーリーのある目）が全部、広さ view の窓に収まる倍率（刻みに切り下げ、範囲に収める）と、
// 収めた目の真ん中を窓の真ん中に置くスクロールの位置。目が無ければ undefined
export function fitView(
  cells: readonly Cell[],
  view: { w: number; h: number },
): { zoom: number; left: number; top: number } | undefined {
  if (cells.length === 0) return undefined
  const x0 = Math.min(...cells.map(c => c.x)) * CELL_W
  const y0 = Math.min(...cells.map(c => c.y)) * CELL_H
  const w = (Math.max(...cells.map(c => c.x)) + 1) * CELL_W - x0
  const h = (Math.max(...cells.map(c => c.y)) + 1) * CELL_H - y0
  const raw = Math.min(view.w / w, view.h / h)
  const zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.floor(raw / ZOOM_STEP + 1e-9) * ZOOM_STEP))
  const z = Math.round(zoom * 10) / 10
  return {
    zoom: z,
    left: Math.max(0, x0 * z - (view.w - w * z) / 2),
    top: Math.max(0, y0 * z - (view.h - h * z) / 2),
  }
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

// 目 c に置くストーリーカードの置き場
export const cardRect = (c: Cell): Rect => ({
  x: c.x * CELL_W + (CELL_W - CARD_W) / 2,
  y: c.y * CELL_H + (CELL_H - CARD_H) / 2,
  w: CARD_W,
  h: CARD_H,
})

// 面の上の点 (x, y) のある目（面の外は、いちばん近い端の目）
export const cellAt = (x: number, y: number): Cell => ({
  x: Math.min(STORY_MAP_COLUMNS - 1, Math.max(0, Math.floor(x / CELL_W))),
  y: Math.min(STORY_MAP_ROWS - 1, Math.max(0, Math.floor(y / CELL_H))),
})

const center = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })

// 置き場 r の真ん中から点 p へ向かう線が、r の縁を出る所（引いている途中の線）
export function edgeToward(r: Rect, p: { x: number; y: number }): { x: number; y: number } {
  const c = center(r)
  const dx = p.x - c.x
  const dy = p.y - c.y
  if (dx === 0 && dy === 0) return c
  const t = Math.min(dx === 0 ? Infinity : r.w / 2 / Math.abs(dx), dy === 0 ? Infinity : r.h / 2 / Math.abs(dy))
  return { x: c.x + dx * t, y: c.y + dy * t }
}

// 矢印の道筋（縦横の折れ線）: 目 from のカードの縁から目 to のカードの縁までの折れ点。形は arrowShape が決め、引けない形（undefined）は描かない
export interface Point {
  x: number
  y: number
}
export function arrowRoute(from: Cell, to: Cell, shape: ArrowShape): Point[] {
  const a = cardRect(from)
  const b = cardRect(to)
  const ca = center(a)
  const cb = center(b)
  const sideX = (r: Rect, toward: number) => (toward > r.x ? r.x + r.w : r.x) // r の、x が toward の側の縁
  const sideY = (r: Rect, toward: number) => (toward > r.y ? r.y + r.h : r.y)
  switch (shape) {
    case "straight":
      return from.y === to.y
        ? [
            { x: sideX(a, cb.x), y: ca.y },
            { x: sideX(b, ca.x), y: cb.y },
          ]
        : [
            { x: ca.x, y: sideY(a, cb.y) },
            { x: cb.x, y: sideY(b, ca.y) },
          ]
    case "step": {
      const gap = Math.max(from.x, to.x) * CELL_W // 2 つの列の間の真ん中
      return [
        { x: sideX(a, cb.x), y: ca.y },
        { x: gap, y: ca.y },
        { x: gap, y: cb.y },
        { x: sideX(b, ca.x), y: cb.y },
      ]
    }
    case "down-first":
      return [
        { x: ca.x, y: sideY(a, cb.y) },
        { x: ca.x, y: cb.y },
        { x: sideX(b, ca.x), y: cb.y },
      ]
    case "side-first":
      return [
        { x: sideX(a, cb.x), y: ca.y },
        { x: cb.x, y: ca.y },
        { x: cb.x, y: sideY(b, ca.y) },
      ]
  }
}

// 点 p が折れ線 points から tol 以内か（矢印を押した所を通る線を探す）
export function nearRoute(points: readonly Point[], p: Point, tol: number): boolean {
  return points.slice(1).some((b, i) => {
    const a = points[i] as Point
    const x = Math.max(Math.min(a.x, b.x), Math.min(Math.max(a.x, b.x), p.x))
    const y = Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), p.y))
    return Math.hypot(p.x - x, p.y - y) <= tol
  })
}

// 目 cells のカード全部と、その間の矢印の折れ線 points を、まわりに少し空けて囲む四角
const CARD_MARGIN = 12
export function boxOfCards(cells: readonly Cell[], points: readonly Point[]): Rect {
  const cards = cells.map(cardRect)
  const xs = [...cards.flatMap(c => [c.x, c.x + c.w]), ...points.map(p => p.x)]
  const ys = [...cards.flatMap(c => [c.y, c.y + c.h]), ...points.map(p => p.y)]
  const x = Math.min(...xs) - CARD_MARGIN
  const y = Math.min(...ys) - CARD_MARGIN
  return { x, y, w: Math.max(...xs) + CARD_MARGIN - x, h: Math.max(...ys) + CARD_MARGIN - y }
}
