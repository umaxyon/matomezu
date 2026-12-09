// 外形: 幅 w・高さ h の四角の中に描く輪郭と、中に字を置ける幅の割合。外形の種類ごとの決まりは、この表に 1 行ずつ書く。
// 形（中に文字を書く形）と描画シェイプの文字枠が同じ表を使う。線のつなぎ口・回した形・置いたときの大きさは、使う側が持つ
import type { Point, Rect, Size } from "../../../core/geom"
import type { MinimapMark } from "../minimap/marks"

export const OUTLINE_FORMS = [
  "rect",
  "rounded",
  "pill",
  "diamond",
  "parallelogram",
  "parallelogram-reversed",
  "trapezoid",
  "trapezoid-reversed",
  "hexagon",
  "ellipse",
  "star",
] as const
export type OutlineForm = (typeof OUTLINE_FORMS)[number]

// 輪郭（四角の左上を原点にした SVG の図形）
export type Outline =
  | { kind: "polygon"; points: readonly Point[] }
  | { kind: "rect"; w: number; h: number; rx: number } // rx は角の丸み（0 なら角は尖る）
  | { kind: "ellipse"; w: number; h: number }

export interface OutlineRule {
  // edge は、斜めの辺が横に食い込む幅か、角の丸み（px。その外形が使うときだけ）
  outline(size: Size, edge: number): Outline
  // 字を置ける幅の、外形の幅に対する割合（ひし形・楕円は中に収まる四角が狭い）
  textRatio: number
  // 斜めの辺が左右に食い込む外形か（字の左右に edge だけ空ける）
  slanted: boolean
  // 字の行の真ん中を置く高さの、外形の高さに対する割合（星は真ん中が四角の真ん中より下にある）
  textMiddle: number
}

const rule = (outline: OutlineRule["outline"], textRatio = 1, slanted = false, textMiddle = 0.5): OutlineRule => ({
  outline,
  textRatio,
  slanted,
  textMiddle,
})
const poly = (list: [number, number][]): Outline => ({ kind: "polygon", points: list.map(([x, y]) => ({ x, y })) })

// 星: 5 つ角の正しい星を、四角いっぱいに伸ばす（上の角が上の辺の真ん中、左右の角が左右の辺に、下の 2 つの角が下の辺に乗る）。
// 角の点は、真ん中から外の角までを 1 とした単位の星（上の角が y = -1）で求め、四角に写す
const STAR_INNER = Math.sin(Math.PI / 10) / Math.sin((3 * Math.PI) / 10) // 内の角の、外の角に対する遠さ
const STAR_UNIT: readonly Point[] = Array.from({ length: 10 }, (_, i) => {
  const a = -Math.PI / 2 + (i * Math.PI) / 5
  const d = i % 2 === 0 ? 1 : STAR_INNER
  return { x: d * Math.cos(a), y: d * Math.sin(a) }
})
const STAR_HALF_W = Math.cos(Math.PI / 10) // 単位の星の幅の半分
const STAR_BOTTOM = Math.cos(Math.PI / 5) // 単位の星の、真ん中から下の角までの高さ
// 字を置ける幅の割合: 内の 5 角形を真ん中の高さで切った幅（右の辺は、-54 度と 18 度の内の角を結ぶ）
const STAR_TEXT_RATIO = (STAR_INNER * innerHalfWidth()) / STAR_HALF_W
function innerHalfWidth(): number {
  const [a, b] = [(-3 * Math.PI) / 10, Math.PI / 10]
  const t = -Math.sin(a) / (Math.sin(b) - Math.sin(a))
  return Math.cos(a) + t * (Math.cos(b) - Math.cos(a))
}
function starOutline({ w, h }: Size): Outline {
  return {
    kind: "polygon",
    points: STAR_UNIT.map(p => ({
      x: ((p.x + STAR_HALF_W) / (2 * STAR_HALF_W)) * w,
      y: ((p.y + 1) / (1 + STAR_BOTTOM)) * h,
    })),
  }
}

export const OUTLINE_RULES: Record<OutlineForm, OutlineRule> = {
  rect: rule(({ w, h }) => ({ kind: "rect", w, h, rx: 0 })),
  rounded: rule(({ w, h }, r) => ({ kind: "rect", w, h, rx: Math.min(r, w / 2, h / 2) })),
  pill: rule(({ w, h }) => ({ kind: "rect", w, h, rx: h / 2 })),
  diamond: rule(
    ({ w, h }) =>
      poly([
        [w / 2, 0],
        [w, h / 2],
        [w / 2, h],
        [0, h / 2],
      ]),
    0.5,
  ),
  parallelogram: rule(
    ({ w, h }, s) =>
      poly([
        [s, 0],
        [w, 0],
        [w - s, h],
        [0, h],
      ]),
    1,
    true,
  ),
  "parallelogram-reversed": rule(
    ({ w, h }, s) =>
      poly([
        [0, 0],
        [w - s, 0],
        [w, h],
        [s, h],
      ]),
    1,
    true,
  ),
  trapezoid: rule(
    ({ w, h }, s) =>
      poly([
        [s, 0],
        [w - s, 0],
        [w, h],
        [0, h],
      ]),
    1,
    true,
  ),
  "trapezoid-reversed": rule(
    ({ w, h }, s) =>
      poly([
        [0, 0],
        [w, 0],
        [w - s, h],
        [s, h],
      ]),
    1,
    true,
  ),
  hexagon: rule(
    ({ w, h }, s) =>
      poly([
        [s, 0],
        [w - s, 0],
        [w, h / 2],
        [w - s, h],
        [s, h],
        [0, h / 2],
      ]),
    1,
    true,
  ),
  ellipse: rule(({ w, h }) => ({ kind: "ellipse", w, h }), Math.SQRT1_2),
  star: rule(starOutline, STAR_TEXT_RATIO, false, 1 / (1 + STAR_BOTTOM)),
}

// 外形 form を幅 w に描いたときの、字の左右に空ける幅（中に収まる四角の狭まりと、斜めの辺の食い込み）
export function outlineTextInset(form: OutlineForm, w: number, edge: number): number {
  const r = OUTLINE_RULES[form]
  return (w - w * r.textRatio) / 2 + (r.slanted ? edge : 0)
}

// 四角の各辺から、つなぎ口までの内寄せ
export interface OutlineInset {
  top: number
  right: number
  bottom: number
  left: number
}
const NO_INSET: OutlineInset = { top: 0, right: 0, bottom: 0, left: 0 }

// 輪郭 o の、辺の真ん中のつなぎ口の内寄せ: 上下は縦の中心線が輪郭と交わる一番上と一番下、
// 左右はその上下の真ん中の高さで横の線が輪郭と交わる一番左と一番右（星の左右・下のように、四角の辺の真ん中が輪郭の外になる形）
export function outlinePortInset(o: Outline): OutlineInset {
  if (o.kind !== "polygon") return NO_INSET
  const xs = o.points.map(p => p.x)
  const ys = o.points.map(p => p.y)
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const across = crossings(o.points, "x", (x0 + x1) / 2)
  if (across.length === 0) return NO_INSET
  const top = Math.min(...across)
  const bottom = Math.max(...across)
  const along = crossings(o.points, "y", (top + bottom) / 2)
  if (along.length === 0) return NO_INSET
  return { top: top - y0, bottom: y1 - bottom, left: Math.min(...along) - x0, right: x1 - Math.max(...along) }
}

// 多角形 points の辺が、軸 axis の値 at の線と交わる所の、もう一方の軸の値
function crossings(points: readonly Point[], axis: "x" | "y", at: number): number[] {
  const other = axis === "x" ? "y" : "x"
  const found: number[] = []
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length] as Point
    if (p[axis] === q[axis]) {
      if (p[axis] === at) found.push(p[other], q[other])
      return
    }
    const t = (at - p[axis]) / (q[axis] - p[axis])
    if (t >= 0 && t <= 1) found.push(p[other] + t * (q[other] - p[other]))
  })
  return found
}

// 輪郭 o を、紙の上の四角 r の所に置いたミニマップの絵
export function outlineMinimapMark(o: Outline, r: Rect): MinimapMark {
  if (o.kind === "polygon") return { kind: "polygon", points: o.points.map(p => ({ x: p.x + r.x, y: p.y + r.y })) }
  if (o.kind === "ellipse") return { kind: "ellipse", x: r.x, y: r.y, w: o.w, h: o.h }
  return { kind: "rect", x: r.x, y: r.y, w: o.w, h: o.h, rx: o.rx }
}
