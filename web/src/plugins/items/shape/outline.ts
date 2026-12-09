// 形の外形と、文字を置ける幅と、線のつなぎ口: 形の種類ごとの決まりは、この表に 1 行ずつ書く（ほかのファイルで種類の名前を比べない）。
// 輪郭と字を置ける幅の割合は base の外形の表（OUTLINE_RULES）から引く。inset は文字の左右に空ける幅（斜めの辺や丸い縁に文字が掛からないように）
import type { Size } from "../../../plugin-api"
import { OUTLINE_RULES, type Outline, type OutlineForm, type Ports } from "../../base"
import { NUMBER_CIRCLE_VARS } from "./paint"

const SHAPE_KINDS = [
  "rounded",
  "diamond",
  "parallelogram",
  "parallelogram-reversed",
  "trapezoid",
  "trapezoid-reversed",
  "hexagon",
  "circle",
  "star",
  "number-circle",
] as const
export type ShapeKind = (typeof SHAPE_KINDS)[number]

// 斜めの辺が横に食い込む幅（px）
export const SLANT = 14
// 回した形（向きが横の台形）の、斜めの辺が縦に食い込む幅（px。形の高さの 1/3 まで）
export const TURNED_SLANT = 10

// 線は、どの形も辺の真ん中（頂点）だけにつなぐ（辺の途中が形の外になるため）。
// 四角の辺の真ん中が輪郭の外になる形（平行四辺形・台形・星）は、輪郭に合わせて内側につなぐ（outline）
const vertices = (outline: (size: Size) => Outline): Ports => ({ midpoints: true, outline })

interface ShapeRule {
  outline(size: Size, slant: number): Outline // slant は斜めの辺の食い込み（形は SLANT、アイコンは小さく）
  form: OutlineForm // base の外形（文字を置ける幅は base の outlineTextInset で決まる）
  pad: number // 外形の空きに足して、字の左右に空ける幅
  size: Size // 置いたときの一番小さい大きさ（キャプションが短いとき）
  ports: Ports // つなぎ口
  // キャプションを切らずに、形の外へはみ出して描くか（星形。形の大きさは字で伸ばさず、字の大きさは項目 captionSize で別に変える）
  overflows?: true
  // 形の塗り・輪郭・字のテーマキーを置き換える CSS 変数（番号の丸。色 color を当てれば、その上を paint.ts が上書きする）
  vars?: Readonly<Record<string, string>>
  // 反時計回りに 90 度回して描くときの輪郭とつなぎ口（回せる形だけ。上の辺が左に、下の辺が右に来る）
  turned?: { outline(size: Size): Outline; ports: Ports }
}

// 回した形の斜めの辺の食い込み
const turnedSlant = (h: number) => Math.min(TURNED_SLANT, h / 3)

const poly = (list: [number, number][]): Outline => ({ kind: "polygon", points: list.map(([x, y]) => ({ x, y })) })

// base の外形 form の形。pad は、斜めの辺の食い込みのほかに文字の左右に空ける幅。つなぎ口は輪郭の辺の真ん中
function formRule(form: OutlineForm, size: Size, pad = 0): ShapeRule {
  const r = OUTLINE_RULES[form]
  return { outline: r.outline, form, pad, size, ports: vertices(s => r.outline(s, SLANT)) }
}

// 回した台形の輪郭（上下の辺が斜め）と、その輪郭の辺の真ん中のつなぎ口
const TURNED_TRAPEZOID = ({ w, h }: Size): Outline => {
  const t = turnedSlant(h)
  return poly([
    [0, t],
    [w, 0],
    [w, h],
    [0, h - t],
  ])
}
const TURNED_TRAPEZOID_REVERSED = ({ w, h }: Size): Outline => {
  const t = turnedSlant(h)
  return poly([
    [0, 0],
    [w, t],
    [w, h - t],
    [0, h],
  ])
}
const turnedRule = (outline: (size: Size) => Outline) => ({ outline, ports: vertices(outline) })

const WIDE: Size = { w: 96, h: 40 }

export const SHAPE_RULES: Record<ShapeKind, ShapeRule> = {
  rounded: formRule("pill", WIDE, 12),
  diamond: formRule("diamond", { w: 112, h: 64 }),
  parallelogram: formRule("parallelogram", WIDE),
  "parallelogram-reversed": formRule("parallelogram-reversed", WIDE),
  trapezoid: {
    ...formRule("trapezoid", WIDE),
    turned: turnedRule(TURNED_TRAPEZOID),
  },
  "trapezoid-reversed": {
    ...formRule("trapezoid-reversed", WIDE),
    turned: turnedRule(TURNED_TRAPEZOID_REVERSED),
  },
  hexagon: formRule("hexagon", WIDE),
  circle: formRule("ellipse", { w: 64, h: 64 }),
  star: { ...formRule("star", { w: 96, h: 92 }), overflows: true },
  "number-circle": { ...formRule("ellipse", { w: 32, h: 32 }), vars: NUMBER_CIRCLE_VARS },
}
