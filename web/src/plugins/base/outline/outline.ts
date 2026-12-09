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
}

const rule = (outline: OutlineRule["outline"], textRatio = 1, slanted = false): OutlineRule => ({
  outline,
  textRatio,
  slanted,
})
const poly = (list: [number, number][]): Outline => ({ kind: "polygon", points: list.map(([x, y]) => ({ x, y })) })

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
}

// 外形 form を幅 w に描いたときの、字の左右に空ける幅（中に収まる四角の狭まりと、斜めの辺の食い込み）
export function outlineTextInset(form: OutlineForm, w: number, edge: number): number {
  const r = OUTLINE_RULES[form]
  return (w - w * r.textRatio) / 2 + (r.slanted ? edge : 0)
}

// 輪郭 o を、紙の上の四角 r の所に置いたミニマップの絵
export function outlineMinimapMark(o: Outline, r: Rect): MinimapMark {
  if (o.kind === "polygon") return { kind: "polygon", points: o.points.map(p => ({ x: p.x + r.x, y: p.y + r.y })) }
  if (o.kind === "ellipse") return { kind: "ellipse", x: r.x, y: r.y, w: o.w, h: o.h }
  return { kind: "rect", x: r.x, y: r.y, w: o.w, h: o.h, rx: o.rx }
}
