// 描画シェイプのふるまい（線の点・字の書き換え・つまみ・選んだときの出し方・見た目の入力Form など）。
// 形は、slide が拡張ポイントに書き足した項目に自分のふるまいを書き、読む側はここの関数で定義から引く。書かない形（テキストレンジ・シェイプなど）は既定のふるまい

import type { CoreCatalog, Rect, ShapeData, Size } from "../../../plugin-api"
import { NO_SHAPE_DEF, shapeDefOf } from "../../base"
import { kit } from "./kit"
import type { FractionPoint } from "./props"
import { fractionIn, movedPoint, pointsOnPaper } from "./rect"
import type { TextLook } from "./text-fit"

// 定義オブジェクトの拡張ポイントに、slide の id を頭に付けて書き足す項目（どれも書かなくてよい。書かなければ既定のふるまい）:
// - line: 点で形を決める線の、点と項目の変換。drawn は引いて置くときの点（free: 引いた跡のすべて・ends: 両端）
// - text: 枠を字に寄せて書く（置いてすぐ字を打ち、ダブルクリックで書き換え、角のつまみで字の大きさも変わる）
// - one-line-text: 胴の中に 1 行の字を書く（ダブルクリックで書き換える。枠は字で変わらない）
// - placed-along: 根元から先へ引いて置く形の、押しただけで置く大きさと引いた長さに応じた高さ
// - handles: 枠のつまみのほかに出す、点のつまみ
// - frame-follow: 枠が変わったときに、同じ書き込みで直す項目
// - selection: 選んだときの出し方
// - style-fields: スライドのバーに並べる見た目の入力Form
// - ink: 色を選ぶ見本の「なし」の色（書かなければ SLIDE_INK）
declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    "@matomezu/slide:line"?: LinePointRule
    "@matomezu/slide:text"?: TextItemRule
    "@matomezu/slide:one-line-text"?: OneLineTextRule
    "@matomezu/slide:placed-along"?: Size & { heightAt(length: number): number }
    "@matomezu/slide:handles"?: HandlePointRule
    "@matomezu/slide:frame-follow"?: FrameFollowRule
    "@matomezu/slide:selection"?: SelectionRule
    "@matomezu/slide:style-fields"?: readonly StyleField[]
    "@matomezu/slide:ink"?: TokenDef
  }
}

type Props = Readonly<Record<string, unknown>>

type ShapeDef = Exclude<ReturnType<typeof shapeDefOf>, typeof NO_SHAPE_DEF>
type TokenDef = ShapeDef["tokens"][number]
const RULE_NAMES = [
  kit.name("line"),
  kit.name("text"),
  kit.name("one-line-text"),
  kit.name("placed-along"),
  kit.name("handles"),
  kit.name("frame-follow"),
  kit.name("selection"),
  kit.name("style-fields"),
  kit.name("ink"),
] as const
type SlideRules = Pick<ShapeDef, (typeof RULE_NAMES)[number]>
const NO_RULES: SlideRules = {}
// item の定義に書いたふるまい（形でなければ何も無い）
function rulesOf(catalog: CoreCatalog, item: string): SlideRules {
  const def = shapeDefOf(catalog, item)
  return def === NO_SHAPE_DEF ? NO_RULES : def
}

// 線の点と項目の変換: 直線は両端（from・to）、自由な線はすべての点（points）
export interface LinePointRule {
  of(props: Props): readonly FractionPoint[]
  props(points: readonly FractionPoint[]): Record<string, unknown>
  drawn: "free" | "ends"
}
export const NOT_LINE = "not-line"
export const lineRuleOf = (catalog: CoreCatalog, item: string): LinePointRule | typeof NOT_LINE =>
  rulesOf(catalog, item)[kit.name("line")] ?? NOT_LINE

// 線の点（線でないアイテムは無し）
export function linePointsOf(catalog: CoreCatalog, item: string, props: Props): readonly FractionPoint[] {
  const rule = lineRuleOf(catalog, item)
  return rule === NOT_LINE ? [] : rule.of(props)
}

// 線の点を動かしたときの項目: 点と、角度を外す（枠を紙の上の点から出し直すため）
export const movedLineProps = (rule: LinePointRule, points: readonly FractionPoint[]): Record<string, unknown> => ({
  ...rule.props(points),
  rotation: null,
})

// 枠を字に寄せて書く形（文字枠と吹き出し）。look は字の置き方、tail は書き換えている間も描く尾の先（吹き出し）、title は書き換えの入力Form の名前
export interface TextItemRule {
  look(props: Props): TextLook
  tail?(props: Props): FractionPoint
  title: "Text frame" | "Callout"
}
// 胴の中に 1 行の字を書く形（矢印）。area は項目 props と大きさ size の枠の中の字の置き場、fontSize は字の大きさ、title は書き換えの入力Form の名前
export interface OneLineTextRule {
  area(props: Props, size: Size): Rect
  fontSize(size: Size): number
  title: "Block arrow"
}
export const NOT_TEXT_ITEM = "not-text-item"
export const textItemRuleOf = (catalog: CoreCatalog, item: string): TextItemRule | typeof NOT_TEXT_ITEM =>
  rulesOf(catalog, item)[kit.name("text")] ?? NOT_TEXT_ITEM
export const oneLineTextRuleOf = (catalog: CoreCatalog, item: string): OneLineTextRule | typeof NOT_TEXT_ITEM =>
  rulesOf(catalog, item)[kit.name("one-line-text")] ?? NOT_TEXT_ITEM

// 字を書く形: ダブルクリックで書き換え、空の字で置く
export const writesText = (catalog: CoreCatalog, item: string): boolean =>
  textItemRuleOf(catalog, item) !== NOT_TEXT_ITEM || oneLineTextRuleOf(catalog, item) !== NOT_TEXT_ITEM
// 角のつまみで、枠と一緒に字の大きさも変わる形（文字枠・吹き出し）
export const scalesText = (catalog: CoreCatalog, item: string): boolean =>
  textItemRuleOf(catalog, item) !== NOT_TEXT_ITEM

// 枠と角度
export interface PaperFrame {
  rect: Rect
  rotation: number
}

// つまみの点 index を紙の上の点 to へ動かしたときの、枠・角度と枠の中の割合の点（min は枠の幅・高さの下限）
export type Reframe = (
  frame: PaperFrame,
  points: readonly FractionPoint[],
  index: number,
  to: { x: number; y: number },
  min: number,
) => PaperFrame & { points: FractionPoint[] }
// 枠はそのままで、点だけを動かす（吹き出しの尾の先）
export const KEEP_FRAME: Reframe = (frame, points, index, to) => ({
  ...frame,
  points: points.map((p, i) => (i === index ? fractionIn(frame.rect, frame.rotation, to) : p)),
})
// 枠を点に合わせ直し、角度を外す（線。紙の上の見た目は変わらない）
const FIT_POINTS: Reframe = (frame, points, index, to, min) => ({
  ...movedPoint(frame.rect, frame.rotation, points, index, to, min),
  rotation: 0,
})

// 枠の左右の辺の真ん中の 2 点（根元と先）
export const AXIS_ENDS: readonly FractionPoint[] = [
  { x: 0, y: 0.5 },
  { x: 1, y: 0.5 },
]
// 紙の上の 2 点（根元 from・先 to）を左右の辺の真ん中に置く、高さ h の枠と角度（0〜360 度）。幅は 2 点の間の長さで、min で止める（止めたら fixed の端を留める）
function frameAlong(
  from: { x: number; y: number },
  to: { x: number; y: number },
  h: number,
  min: number,
  fixed: "from" | "to" = "from",
): PaperFrame {
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  const length = Math.max(Math.hypot(to.x - from.x, to.y - from.y), min)
  // 留めた端から、長さの半分だけ向きに沿って進んだ（先を留めたなら戻った）所が真ん中
  const kept = fixed === "from" ? from : to
  const sign = fixed === "from" ? 1 : -1
  const center = {
    x: kept.x + (sign * Math.cos(angle) * length) / 2,
    y: kept.y + (sign * Math.sin(angle) * length) / 2,
  }
  const degrees = Math.round((((angle * 180) / Math.PI + 360) % 360) * 100) / 100
  return {
    rect: { x: center.x - length / 2, y: center.y - h / 2, w: length, h },
    rotation: degrees === 360 ? 0 : degrees,
  }
}
// 根元か先を動かすと、もう一方の端を紙に留めて、2 点を結ぶ向きに枠を回し、幅を 2 点の間の長さにする（高さはそのまま。幅は min で止める）
export const ALONG_AXIS: Reframe = (frame, _points, index, to, min) => {
  const [base, tip] = pointsOnPaper(frame.rect, frame.rotation, AXIS_ENDS)
  const moved =
    index === 0
      ? frameAlong(to, tip ?? to, frame.rect.h, min, "to")
      : frameAlong(base ?? to, to, frame.rect.h, min, "from")
  return { ...moved, points: [...AXIS_ENDS] }
}

export const NOT_PLACED_ALONG = "not-placed-along"
// item を、紙の上の点 from から to へ引いて置く枠と角度（moved でなければ from を左上に右向き）。引いて置く形でなければ NOT_PLACED_ALONG
export function placedAlong(
  catalog: CoreCatalog,
  item: string,
  from: { x: number; y: number },
  to: { x: number; y: number },
  moved: boolean,
  min: number,
): PaperFrame | typeof NOT_PLACED_ALONG {
  const size = rulesOf(catalog, item)[kit.name("placed-along")]
  if (!size) return NOT_PLACED_ALONG
  if (!moved) return { rect: { x: from.x, y: from.y, w: size.w, h: size.h }, rotation: 0 }
  return frameAlong(from, to, size.heightAt(Math.hypot(to.x - from.x, to.y - from.y)), min)
}

// 始めと終わりの 2 点で向きが決まる形（直線・矢印）。引いて置くとき、Shift で向きを丸める
export function drawnByEnds(catalog: CoreCatalog, item: string): boolean {
  const line = lineRuleOf(catalog, item)
  return line === NOT_LINE ? rulesOf(catalog, item)[kit.name("placed-along")] !== undefined : line.drawn === "ends"
}

// 点のつまみ: of は枠の中の割合の点、moved は点を動かしたときの項目、reframe は動かしたときの枠の直し方
export interface HandleSubject {
  props: Props
  size: Size
  catalog: CoreCatalog
}
export interface HandlePointRule {
  of(on: HandleSubject): readonly FractionPoint[]
  moved(points: readonly FractionPoint[], on: HandleSubject): Record<string, unknown>
  reframe: Reframe
}
// 線の点のつまみ
export const lineHandles = (rule: LinePointRule): HandlePointRule => ({
  of: ({ props }) => rule.of(props),
  moved: points => movedLineProps(rule, points),
  reframe: FIT_POINTS,
})
export function handlePointsOf(
  item: string,
  on: HandleSubject,
): { points: readonly FractionPoint[]; reframe: Reframe } {
  const rule = rulesOf(on.catalog, item)[kit.name("handles")]
  return rule ? { points: rule.of(on), reframe: rule.reframe } : { points: [], reframe: KEEP_FRAME }
}
export const movedHandleProps = (
  item: string,
  points: readonly FractionPoint[],
  on: HandleSubject,
): Record<string, unknown> => rulesOf(on.catalog, item)[kit.name("handles")]?.moved(points, on) ?? {}

// 枠が from から to へ変わったときに直す項目（直さないなら null）。before・after は変える前と後の項目
export type FrameFollowRule = (
  before: Props,
  after: Props,
  from: PaperFrame,
  to: PaperFrame,
) => Record<string, unknown> | null
export const followsFrame = (catalog: CoreCatalog, item: string): boolean =>
  rulesOf(catalog, item)[kit.name("frame-follow")] !== undefined
export function propsOnFrameChange(
  catalog: CoreCatalog,
  item: string,
  before: Props,
  after: Props,
  from: PaperFrame,
  to: PaperFrame,
): Props {
  const rule = rulesOf(catalog, item)[kit.name("frame-follow")]
  if (!rule || sameFrame(from, to)) return after
  const changed = rule(before, after, from, to)
  return changed ? { ...after, ...changed } : after
}
const sameFrame = (a: PaperFrame, b: PaperFrame) =>
  a.rotation === b.rotation &&
  a.rect.x === b.rect.x &&
  a.rect.y === b.rect.y &&
  a.rect.w === b.rect.w &&
  a.rect.h === b.rect.h

// 選んだときの出し方: grips は枠のつまみ（frame: 8 つ・height: 上下の辺だけで、真ん中の線を留めて両側に広げる・none: 出さずに点で形を変える）、
// angle はバーの角度（number: 数字で入れる・level: 水平に戻す）、turnGrip は回すつまみを出すか（回せる物だけ）、
// squarable は Ctrl（Mac は Command）で、置くときと角のつまみを引くときに縦横をそろえる（正円・正方形）。書かない形は、枠のつまみ 8 つ・「水平に戻す」・回すつまみ
export interface SelectionRule {
  grips: "frame" | "height" | "none"
  angle: "number" | "level"
  turnGrip: boolean
  squarable: boolean
}
export const FRAME_SELECTION: SelectionRule = { grips: "frame", angle: "level", turnGrip: true, squarable: false }
export const selectionRuleOf = (catalog: CoreCatalog, item: string): SelectionRule =>
  rulesOf(catalog, item)[kit.name("selection")] ?? FRAME_SELECTION
export const squarable = (catalog: CoreCatalog, item: string): boolean => selectionRuleOf(catalog, item).squarable

// スライドのバーに並べる見た目の入力Form
export type StyleField =
  | "text-color"
  | "text-align"
  | "text-v-align"
  | "color"
  | "width"
  | "dashed"
  | "arrow"
  | "fill"
  | "outline"
  | "outline-width"
  | "box-fill"
  | "box-outline"
  | "box-outline-width"
  | "box-form"
  | "form"
  | "tail-fixed"
  | "arrow-heads"
  | "pattern"
  | "corner"
  | "join"
export const styleFieldsOf = (catalog: CoreCatalog, item: string): readonly StyleField[] =>
  rulesOf(catalog, item)[kit.name("style-fields")] ?? []

// 色を選ぶ見本の「なし」の色（書かない形は otherwise）
export const inkOf = (catalog: CoreCatalog, item: string, otherwise: TokenDef): TokenDef =>
  rulesOf(catalog, item)[kit.name("ink")] ?? otherwise
