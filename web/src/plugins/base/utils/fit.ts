// 右クリックのメニューや選ぶ物の吹き出し（ChoiceBubble）を表示領域に収める置き方
import type { Point, Size } from "../../../core/geom"

// 大きさ size の四角の左上を at に置き、bounds（左上が 0, 0 の範囲）からはみ出す分だけ左と上に戻す（範囲より大きければ左上をそろえる）
export function fitInside(at: Point, size: Size, bounds: Size): Point {
  return {
    x: Math.max(0, Math.min(at.x, bounds.w - size.w)),
    y: Math.max(0, Math.min(at.y, bounds.h - size.h)),
  }
}

// 吹き出しを出す点。above は、下に入らないときに吹き出しの下端をそろえる高さ。
// side が above なら、先に above の上に置き、窓の上に入らなければ点の下へ返す
export interface BubbleAt extends Point {
  above?: number
  side?: "below" | "above"
}

// 点と吹き出しのあいだ
const GAP = 4

// 窓の中の四角
interface ScreenRect {
  left: number
  top: number
  right: number
  bottom: number
}

// 大きさ size の吹き出しの左上: at の下に置き、窓の下に入らなければ above の上へ返し（side が above なら上と下を逆に試し）、そのうえで窓に収める。gap は点と吹き出しのあいだ
export function placeBubble(at: BubbleAt, size: Size, view: Size, gap = GAP): Point {
  const below = at.y + gap
  const above = (at.above ?? at.y) - gap - size.h
  const y = at.side === "above" ? (above >= 0 ? above : below) : below + size.h <= view.h ? below : above
  return fitInside({ x: at.x, y }, size, view)
}

// 押す物 anchor（窓の中の四角）に添える、大きさ size の吹き出しの左上と、出した側（Tip）。
// side の側に置き、入らなければ逆の側へ返す。align が start なら押す物の左端に、end なら右端にそろえ、窓に収める
export function placeBubbleBy(
  anchor: ScreenRect,
  size: Size,
  view: Size,
  side: "below" | "above",
  align: "start" | "end",
  gap: number,
): Point & { side: "below" | "above" } {
  const x = align === "start" ? anchor.left : anchor.right - size.w
  const at = placeBubble({ x, y: anchor.bottom, above: anchor.top, side }, size, view, gap)
  return { ...at, side: at.y < anchor.top ? "above" : "below" }
}

// 押す物 opener の下に、左端をそろえて開いた物 opened を、見えている所 seen に収める置き方。x は左右へずらす幅（入り切らなければ左をそろえる）、
// above は、下に入らず上なら入るので上に開くか。gap は押す物と開いた物のあいだ
export function keepOpenedIn(
  opened: ScreenRect,
  opener: ScreenRect,
  seen: ScreenRect,
  gap = GAP,
): { x: number; above: boolean } {
  const size = { w: opened.right - opened.left, h: opened.bottom - opened.top }
  const at = fitInside({ x: opened.left - seen.left, y: 0 }, { w: size.w, h: 0 }, { w: seen.right - seen.left, h: 0 })
  const below = opener.bottom + gap + size.h <= seen.bottom
  return { x: at.x + seen.left - opened.left, above: !below && opener.top - gap - size.h >= seen.top }
}
