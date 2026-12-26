// 描画シェイプの四角の計算（紙の上の px。角度は度で、時計回り、四角の中心まわり）。つまみで大きさを変えたときの新しい四角と、回すつまみで決まる角度、ドラッグで描いた線の四角、描く大きさと描いた外枠。
// 大きさを変えるときは、つかんでいない側の辺（角なら向かいの角）が紙の上で動かないようにする
import type { CoreCatalog, PlacedShape, Point, Rect, Size } from "../../../plugin-api"
import { clamp, NO_SIZE, slideScaleOf } from "../../base"

// 形のアイテムの props（描画シェイプの項目を名前で読む）
export const shapeProps = (shape: PlacedShape): Record<string, unknown> => shape.props as Record<string, unknown>
// 形のアイテムの角度（度。書いていなければ 0）
export const rotationOf = (shape: PlacedShape): number => (shapeProps(shape).rotation as number | undefined) ?? 0

// つかんだ辺（角なら 2 つ）
export interface Grip {
  left?: boolean
  right?: boolean
  top?: boolean
  bottom?: boolean
}

// 角のつまみか（横の辺と縦の辺を一緒に動かす）
export const isCorner = (grip: Grip): boolean =>
  (grip.left === true || grip.right === true) && (grip.top === true || grip.bottom === true)

const rad = (deg: number): number => (deg * Math.PI) / 180

// 点 p を原点のまわりに deg 度（時計回り）回す
function turn(p: Point, deg: number): Point {
  const c = Math.cos(rad(deg))
  const s = Math.sin(rad(deg))
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c }
}

export const centerOf = (f: Rect): Point => ({ x: f.x + f.w / 2, y: f.y + f.h / 2 })

// 四角の四隅の紙の上の位置（左上・右上・右下・左下の順。角度をかけたあと）
export function cornersOf(f: Rect, rotation: number): readonly Point[] {
  const c = centerOf(f)
  return [
    { x: -f.w / 2, y: -f.h / 2 },
    { x: f.w / 2, y: -f.h / 2 },
    { x: f.w / 2, y: f.h / 2 },
    { x: -f.w / 2, y: f.h / 2 },
  ].map(p => {
    const t = turn(p, rotation)
    return { x: c.x + t.x, y: c.y + t.y }
  })
}

// 角をつかんだときに揃える形: square は正方形（長い方に揃える）、ratio は元の枠の縦横の比（大きく変わった方に揃える）。
// sum も元の枠の縦横の比だが、幅と高さの和の倍率に揃える（横長の文字枠を縦に少し引いただけで、何倍にもならない。片方の辺を縮めるだけでも縮む）。
// across は、上下の辺をつかんだとき、反対の辺も同じだけ動かして真ん中の線を留める（矢印の太さ）
export type Keep = "free" | "square" | "ratio" | "sum" | "across"

// grip をつかんで、紙の上で by だけ引いたあとの枠。min は幅・高さの下限（数なら幅も高さも同じ下限）。keep は、角をつかんだときに揃える形
export function resizedRect(
  f: Rect,
  rotation: number,
  grip: Grip,
  by: Point,
  min: number | Size,
  keep: Keep = "free",
): Rect {
  const minW = typeof min === "number" ? min : min.w
  const minH = typeof min === "number" ? min : min.h
  const d = turn(by, -rotation)
  const horizontal = grip.left === true || grip.right === true
  const vertical = grip.top === true || grip.bottom === true
  let l = grip.left ? d.x : 0
  let r = f.w + (grip.right ? d.x : 0)
  let t = grip.top ? d.y : 0
  let b = f.h + (grip.bottom ? d.y : 0)
  if (keep === "across") {
    if (grip.top) b = f.h - d.y
    if (grip.bottom) t = -d.y
  }
  // 和の倍率は、下限で止める前の辺から決める（低い枠の高さが下限で止まっても、引いた分だけ縮む）
  const summed = (r - l + b - t) / (f.w + f.h)
  // 下限より小さくならないよう、つかんだ辺を止める（真ん中の線を留めるなら、両方の辺を止める）
  if (r - l < minW) {
    if (grip.left) l = r - minW
    else r = l + minW
  }
  if (b - t < minH) {
    if (keep === "across") {
      t = (f.h - minH) / 2
      b = t + minH
    } else if (grip.top) t = b - minH
    else b = t + minH
  }
  // 角をつかんで揃えるなら、正方形は縦横の長い方に、比は大きく変わった方か和の倍率に揃える（つかんだ角の反対側の角を動かさない）
  if ((keep === "square" || keep === "ratio" || keep === "sum") && horizontal && vertical) {
    // 和の倍率は、幅も高さも下限を割らない所で止める（初めから下限より小さい枠は、今の大きさで止める）
    const scale =
      keep === "sum"
        ? Math.max(summed, Math.min(1, Math.max(minW / f.w, minH / f.h)))
        : Math.max((r - l) / f.w, (b - t) / f.h)
    const side = Math.max(r - l, b - t)
    const w = keep === "square" ? side : f.w * scale
    const h = keep === "square" ? side : f.h * scale
    if (grip.left) l = r - w
    else r = l + w
    if (grip.top) t = b - h
    else b = t + h
  }
  const w = r - l
  const h = b - t
  // 新しい中心は、古い中心から枠の中で動いた分を、角度をかけて紙の上に直した所
  const shift = turn({ x: (l + r) / 2 - f.w / 2, y: (t + b) / 2 - f.h / 2 }, rotation)
  const c = centerOf(f)
  return { x: c.x + shift.x - w / 2, y: c.y + shift.y - h / 2, w, h }
}

// 枠 f を、幅 w・高さ h に合わせた枠（つかんだ角 grip の側が動き、向かいの角は、角度をかけたあとの紙の上で動かない。grip が無ければ右と下が動く。広がることも縮むこともある）
export function fittedRect(
  f: Rect,
  rotation: number,
  need: { w: number; h: number },
  grip: Grip = { right: true, bottom: true },
): Rect {
  const dw = need.w - f.w
  const dh = need.h - f.h
  if (dw === 0 && dh === 0) return f
  const by = turn({ x: grip.left ? -dw : dw, y: grip.top ? -dh : dh }, rotation)
  const { x, y, w, h } = resizedRect(f, rotation, grip, by, 0)
  return { x, y, w, h }
}

// 枠 f を幅 w・高さ h に合わせ、横の寄せ align と縦の位置 vAlign の辺（中央なら真ん中）を紙の上で動かさない。傾けていても、その辺の点が紙の上で動かない
export function alignedFittedRect(
  f: Rect,
  rotation: number,
  need: { w: number; h: number },
  align: "left" | "center" | "right" = "left",
  vAlign: "top" | "middle" | "bottom" = "top",
): Rect {
  if (need.w === f.w && need.h === f.h) return f
  const keep = {
    x: align === "left" ? -f.w / 2 : align === "center" ? 0 : f.w / 2,
    y: vAlign === "top" ? -f.h / 2 : vAlign === "middle" ? 0 : f.h / 2,
  }
  const next = {
    x: align === "left" ? -need.w / 2 : align === "center" ? 0 : need.w / 2,
    y: vAlign === "top" ? -need.h / 2 : vAlign === "middle" ? 0 : need.h / 2,
  }
  const held = turn(keep, rotation)
  const after = turn(next, rotation)
  const c = centerOf(f)
  return {
    x: c.x + held.x - after.x - need.w / 2,
    y: c.y + held.y - after.y - need.h / 2,
    w: need.w,
    h: need.h,
  }
}

// 角度を -180 を超え 180 以下にそろえる
export function normalizeAngle(deg: number): number {
  const m = ((((deg + 180) % 360) + 360) % 360) - 180
  return m === -180 ? 180 : m
}

// 回すつまみをつかんだときの角度 from から、ポインタが center のまわりに start の向きから now の向きへ動いたあとの角度。snap（度）を渡せば、その倍数に丸める
export function rotatedTo(from: number, center: Point, start: Point, now: Point, snap?: number): number {
  const a = Math.atan2(start.y - center.y, start.x - center.x)
  const b = Math.atan2(now.y - center.y, now.x - center.x)
  const raw = from + ((b - a) * 180) / Math.PI
  const deg = snap ? Math.round(raw / snap) * snap : raw
  return normalizeAngle(Math.round(deg * 100) / 100)
}

// ドラッグで描いた点の並び points を入れる枠と、枠の中の割合にした点。枠は幅・高さが min 未満にならない（線が水平・垂直のとき）
export function drawnRect(points: readonly Point[], min: number | Size): { rect: Rect; fractions: Point[] } {
  const least = typeof min === "number" ? { w: min, h: min } : min
  const xs = points.map(p => p.x)
  const ys = points.map(p => p.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  const w = Math.max(Math.max(...xs) - x, least.w)
  const h = Math.max(Math.max(...ys) - y, least.h)
  return {
    rect: { x, y, w, h },
    fractions: points.map(p => ({
      x: clamp(Math.round(((p.x - x) / w) * 1000) / 1000, 0, 1),
      y: clamp(Math.round(((p.y - y) / h) * 1000) / 1000, 0, 1),
    })),
  }
}

// 点の並びを間引く（隣の点との間が dist 未満の点を捨てる。最後の点は残す）。ドラッグで描いた線の点を増やしすぎない
export function thinned(points: readonly Point[], dist: number): Point[] {
  const out: Point[] = []
  for (const p of points) {
    const last = out.at(-1)
    if (!last || Math.hypot(p.x - last.x, p.y - last.y) >= dist) out.push(p)
  }
  const end = points.at(-1)
  if (end && out.at(-1) !== end) out.push(end)
  return out
}

// 枠の幅を oldW から w にする倍率で拡大したときの、文字の大きさ fontSize の新しい値（幅の倍率で変え、小数 2 桁に丸める）
export const scaledFontSize = (fontSize: number, w: number, oldW: number): number =>
  Math.round(((fontSize * w) / oldW) * 100) / 100

// 角度をかけた四角を囲む、軸に沿った四角
export function boundsOf(f: Rect, rotation: number): Rect {
  const corners = cornersOf(f, rotation)
  const xs = corners.map(p => p.x)
  const ys = corners.map(p => p.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

// 四角を全部囲む四角（無ければ null）
export function unionOf(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null
  const x = Math.min(...rects.map(r => r.x))
  const y = Math.min(...rects.map(r => r.y))
  return {
    x,
    y,
    w: Math.max(...rects.map(r => r.x + r.w)) - x,
    h: Math.max(...rects.map(r => r.y + r.h)) - y,
  }
}

// 2 つの四角が重なるか（辺が触れるだけでも重なる）
export const touches = (a: Rect, b: Rect): boolean =>
  a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h

// 2 点を向かい合う角にした四角（ドラッグ枠）
export const spanOf = (a: Point, b: Point): Rect => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
})

// 紙の上の点 points を、四角 rect の中心のまわりに rotation 度回す
export function turnedAround(rect: Rect, rotation: number, points: readonly Point[]): Point[] {
  const c = centerOf(rect)
  return points.map(p => {
    const t = turn({ x: p.x - c.x, y: p.y - c.y }, rotation)
    return { x: c.x + t.x, y: c.y + t.y }
  })
}

// 線の点（枠の中の割合）を、紙の上の点にする（角度をかけたあと）
export function pointsOnPaper(rect: Rect, rotation: number, points: readonly Point[]): Point[] {
  const c = centerOf(rect)
  return points.map(p => {
    const t = turn({ x: (p.x - 0.5) * rect.w, y: (p.y - 0.5) * rect.h }, rotation)
    return { x: c.x + t.x, y: c.y + t.y }
  })
}

// 紙の上の点 at を、角度 rotation の枠 rect の中の割合にする（pointsOnPaper の逆。枠の外なら 0〜1 の外）
export function fractionIn(rect: Rect, rotation: number, at: Point): Point {
  const c = centerOf(rect)
  const t = turn({ x: at.x - c.x, y: at.y - c.y }, -rotation)
  return { x: rect.w > 0 ? t.x / rect.w + 0.5 : 0.5, y: rect.h > 0 ? t.y / rect.h + 0.5 : 0.5 }
}

// 点 to を、点 from から見て 15 度ずつの向きに丸める（長さは保つ。水平・垂直・斜めにもなる）
export function snappedTo15(from: Point, to: Point): Point {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const step = Math.PI / 12
  const angle = Math.round(Math.atan2(dy, dx) / step) * step
  const length = Math.hypot(dx, dy)
  return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length }
}

// 線の点 index を、紙の上の点 to へ動かしたあとの、線を入れる枠と枠の中の割合の点。角度は無くなる（紙の上の見た目は変わらない）。min は枠の幅・高さの下限
export function movedPoint(
  rect: Rect,
  rotation: number,
  points: readonly Point[],
  index: number,
  to: Point,
  min: number,
): { rect: Rect; points: Point[] } {
  const onPaper = pointsOnPaper(rect, rotation, points)
  onPaper[index] = to
  const { rect: next, fractions } = drawnRect(onPaper, min)
  return { rect: next, points: fractions }
}

// 形のアイテムの四角（書いていない幅・高さは 0。描く形は sizedShapes で大きさを書いてから渡す）
export const rectOf = (shape: PlacedShape): Rect => ({ x: shape.x, y: shape.y, w: shape.w ?? 0, h: shape.h ?? 0 })

// 描く形の並び: どの形にも、紙の上の大きさ（base の slideScaleOf の外の大きさ。大きさが項目で決まる形は項目から）を w・h に書く。データには戻さない
export const sizedShapes = (catalog: CoreCatalog, shapes: readonly PlacedShape[]): PlacedShape[] =>
  shapes.map(s => {
    const size = slideScaleOf(catalog, s)
    return size === NO_SIZE ? s : { ...s, w: size.outer.w, h: size.outer.h }
  })

// 描いた外枠: 描く大きさを書いた形（sizedShapes）を、回したあとに囲む、軸に沿った四角
export const drawnBoundsOf = (sized: PlacedShape): Rect => boundsOf(rectOf(sized), rotationOf(sized))

// 始めの点 start から今の点 at への縦横を、長い方に揃えた終わりの点
export function squaredEnd(start: Point, at: Point): Point {
  const side = Math.max(Math.abs(at.x - start.x), Math.abs(at.y - start.y))
  return { x: start.x + (at.x < start.x ? -side : side), y: start.y + (at.y < start.y ? -side : side) }
}
// 書く位置と大きさの丸め（小数 2 桁）
export const round = (n: number): number => Math.round(n * 100) / 100
export const roundRect = (f: Rect): Rect => ({ x: round(f.x), y: round(f.y), w: round(f.w), h: round(f.h) })
