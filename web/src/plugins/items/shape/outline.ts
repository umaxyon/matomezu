// 形の外形と、文字を置ける幅と、線のつなぎ口: 形の種類ごとの決まりは、この表に 1 行ずつ書く（ほかのファイルで種類の名前を比べない）。
// 輪郭と字を置ける幅の割合は base の外形の表（OUTLINE_RULES）から引く。inset は文字の左右に空ける幅（斜めの辺や丸い縁に文字が掛からないように）
import type { Size } from "../../../plugin-api"
import { OUTLINE_RULES, type Outline, type OutlineForm, type Ports } from "../../base"

const SHAPE_KINDS = [
  "rounded",
  "diamond",
  "parallelogram",
  "parallelogram-reversed",
  "trapezoid",
  "trapezoid-reversed",
  "hexagon",
  "circle",
] as const
export type ShapeKind = (typeof SHAPE_KINDS)[number]

// 斜めの辺が横に食い込む幅（px）
export const SLANT = 14
// 回した形（向きが横の台形）の、斜めの辺が縦に食い込む幅（px。形の高さの 1/3 まで）
export const TURNED_SLANT = 10

// 線は、どの形も辺の真ん中（頂点）だけにつなぐ（辺の途中が形の外になるため）。
// 左右の辺の真ん中が四角より内側にある形（平行四辺形・台形）は、食い込みの半分だけ内側につなぐ
const VERTICES: Ports = { midpoints: true }
const INSET_VERTICES: Ports = { midpoints: true, insetX: SLANT / 2 }

interface ShapeRule {
  outline(size: Size, slant: number): Outline // slant は斜めの辺の食い込み（形は SLANT、アイコンは小さく）
  // 文字を置ける幅の、形の幅に対する割合（ひし形・円は中に収まる四角が狭い）と、左右に空ける幅
  textRatio: number
  inset: number
  size: Size // 置いたときの一番小さい大きさ（キャプションが短いとき）
  ports: Ports // つなぎ口
  // 反時計回りに 90 度回して描くときの輪郭とつなぎ口（回せる形だけ。上の辺が左に、下の辺が右に来る）
  turned?: { outline(size: Size): Outline; ports: Ports }
}

// 回した形の斜めの辺の食い込み
const turnedSlant = (h: number) => Math.min(TURNED_SLANT, h / 3)
// 回した台形は、上下の辺の真ん中が四角より内側にあるので、食い込みの半分だけ内側につなぐ
const TURNED_VERTICES: Ports = { midpoints: true, insetY: TURNED_SLANT / 2 }

const poly = (list: [number, number][]): Outline => ({ kind: "polygon", points: list.map(([x, y]) => ({ x, y })) })

// base の外形 form の形。pad は、斜めの辺の食い込みのほかに文字の左右に空ける幅
function formRule(form: OutlineForm, size: Size, ports: Ports, pad = 0): ShapeRule {
  const r = OUTLINE_RULES[form]
  return { outline: r.outline, textRatio: r.textRatio, inset: pad + (r.slanted ? SLANT : 0), size, ports }
}

const WIDE: Size = { w: 96, h: 40 }

export const SHAPE_RULES: Record<ShapeKind, ShapeRule> = {
  rounded: formRule("pill", WIDE, VERTICES, 12),
  diamond: formRule("diamond", { w: 112, h: 64 }, VERTICES),
  parallelogram: formRule("parallelogram", WIDE, INSET_VERTICES),
  "parallelogram-reversed": formRule("parallelogram-reversed", WIDE, INSET_VERTICES),
  trapezoid: {
    ...formRule("trapezoid", WIDE, INSET_VERTICES),
    turned: {
      outline: ({ w, h }) => {
        const t = turnedSlant(h)
        return poly([
          [0, t],
          [w, 0],
          [w, h],
          [0, h - t],
        ])
      },
      ports: TURNED_VERTICES,
    },
  },
  "trapezoid-reversed": {
    ...formRule("trapezoid-reversed", WIDE, INSET_VERTICES),
    turned: {
      outline: ({ w, h }) => {
        const t = turnedSlant(h)
        return poly([
          [0, 0],
          [w, t],
          [w, h - t],
          [0, h],
        ])
      },
      ports: TURNED_VERTICES,
    },
  },
  hexagon: formRule("hexagon", WIDE, VERTICES),
  circle: formRule("ellipse", { w: 64, h: 64 }, VERTICES),
}
