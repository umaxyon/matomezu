// 模様: 描画シェイプ「模様」（slide-pattern）が枠の中を埋める描き方の組。slide が列挙 pattern を宣言し、13 の値を足す。追加プラグインも値を足せる。
// 値の data が描き方: タイル（tile。決まった大きさのタイルを敷き詰める）か、matomezu が描き方を持つ物（arcs: 起点の隅を中心にした同心の円弧・solid: 無地・
// gradient: 始まりの点の色から終わりの点へ透ける）。
// 模様の項目 pattern は値の id。機能台帳に無い値（足したプラグインを外した）の模様は、データは残し、枠だけを描く
import { z } from "zod"
import { type CoreCatalog, enumValuesOf } from "../../../plugin-api"
import { kit } from "./kit"

// タイルの中の線 1 本か塗り 1 つ: SVG の path の d（タイルの左上が 0, 0）。at があれば、その位置に scale 倍で置く（同じ形を何度も置くとき）
const TileMark = z.strictObject({
  d: z
    .string()
    .min(1)
    .max(4000)
    .regex(/^[MmLlHhVvCcSsQqTtAaZz0-9.,eE\s-]+$/),
  paint: z.enum(["stroke", "fill"]),
  width: z.number().positive().max(20).optional(), // 線の太さ（無ければ 2）
  evenOdd: z.boolean().optional(), // 塗りで、重なった所を抜く（影絵の目など）
  at: z.strictObject({ x: z.number(), y: z.number(), scale: z.number().positive() }).optional(),
})
export type TileMark = z.output<typeof TileMark>

// タイル: 大きさ（ふつうの密度で、紙の上の px）と中身。angle は敷き詰めた全体の角度（斜めの帯など）
const Tile = z.strictObject({
  w: z.number().min(4).max(400),
  h: z.number().min(4).max(400),
  angle: z.number().min(-180).max(180).optional(),
  marks: z.array(TileMark).min(1).max(20),
})
export type Tile = z.output<typeof Tile>

// 描き方 draw と、tile のときのタイル（tile のときだけ、必ず持つ）
const PatternData = z
  .strictObject({ draw: z.enum(["tile", "arcs", "solid", "gradient"]), tile: Tile.optional() })
  .refine(d => (d.draw === "tile") === (d.tile !== undefined), "tile is given exactly when draw is tile")
export type PatternData = z.output<typeof PatternData>

export const PATTERN = kit.defineEnum({
  id: "pattern",
  title: "Pattern",
  aiDescription:
    "The patterns a pattern shape (@matomezu/slide:slide-pattern) fills its frame with: its pattern prop takes the id of one of them.",
  value: PatternData,
})

// 円弧の間隔（ふつうの密度で、紙の上の px）
export const ARC_STEP = 28

// 間隔（項目 spacing）: タイルの大きさ（中の印も）と円弧の間隔の倍率。取れる範囲と、項目が無いときの倍率
export const SPACING = { min: 0.6, max: 4, initial: 1.6 } as const

// 起点の隅（円弧の中心・グラデーションの色の隅・タイルを敷き始める隅）
export const CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const
export type Corner = (typeof CORNERS)[number]

// 描き方ごとに効く項目（描く所・バー・つまみがここから引く）: 間隔と起点の隅はタイルと円弧に、始まりと終わり（ends。項目 from・to）はグラデーションに効く
type PatternField = "spacing" | "corner" | "ends"
const APPLIES: Readonly<Record<PatternData["draw"], readonly PatternField[]>> = {
  tile: ["spacing", "corner"],
  arcs: ["spacing", "corner"],
  gradient: ["ends"],
  solid: [],
}
export const patternFieldApplies = (data: PatternData, field: PatternField): boolean =>
  APPLIES[data.draw].includes(field)

// 間隔のつまみ: 起点の隅から内へ、模様 1 つ分ずつ進んだ所に置き、隅から SPACING_REACH（紙の上の px）以上離れた最初の所を使う
// （狭いときに、枠の角の大きさを変えるつまみと重ならないように）。タイルは w・h ずつ斜めに（角度を持つタイルも回さずに）、
// 円弧は 45 度の向きの弧の上。枠の外に出るときは枠の縁に止める。動かすと、隅から内への向きに測った長さの比で倍率を変える
const SPACING_REACH = 40

// 倍率 1 のときの、模様 1 つ分の内への進み（紙の上の px）。間隔の効かない描き方は undefined
function spacingStepOf(data: PatternData): { x: number; y: number } | undefined {
  if (data.draw === "tile" && data.tile) return { x: data.tile.w, y: data.tile.h }
  if (data.draw === "arcs") return { x: ARC_STEP / Math.SQRT2, y: ARC_STEP / Math.SQRT2 }
  return undefined
}

// 起点の隅 corner の、枠の中の割合の点と、内への向き
const cornerAt = (corner: Corner) => ({
  x: corner.endsWith("right") ? 1 : 0,
  y: corner.startsWith("bottom") ? 1 : 0,
  dx: corner.endsWith("right") ? -1 : 1,
  dy: corner.startsWith("bottom") ? -1 : 1,
})

// 間隔 spacing の模様の、大きさ size の枠の中での、間隔のつまみの点（枠の中の割合）。間隔の効かない描き方は undefined
export function spacingHandleOf(
  data: PatternData,
  corner: Corner,
  spacing: number,
  size: { w: number; h: number },
): { x: number; y: number } | undefined {
  const step = spacingStepOf(data)
  if (step === undefined || size.w <= 0 || size.h <= 0) return undefined
  const k = Math.max(1, Math.ceil(SPACING_REACH / (Math.hypot(step.x, step.y) * spacing)))
  const c = cornerAt(corner)
  const clamp = (n: number) => Math.min(Math.max(n, 0), 1)
  return {
    x: clamp(c.x + (c.dx * step.x * spacing * k) / size.w),
    y: clamp(c.y + (c.dy * step.y * spacing * k) / size.h),
  }
}

// 間隔のつまみを to（枠の中の割合）へ動かしたときの間隔（取れる範囲に収め、小数 2 桁に丸める）
export function spacingMovedTo(
  data: PatternData,
  corner: Corner,
  spacing: number,
  size: { w: number; h: number },
  to: { x: number; y: number },
): number {
  const step = spacingStepOf(data)
  const from = spacingHandleOf(data, corner, spacing, size)
  if (step === undefined || from === undefined) return spacing
  const c = cornerAt(corner)
  const len = Math.hypot(step.x, step.y)
  // 隅から内への向きに測った、点 p までの長さ（紙の上の px）
  const reach = (p: { x: number; y: number }) =>
    ((p.x - c.x) * size.w * c.dx * step.x + (p.y - c.y) * size.h * c.dy * step.y) / len
  const start = reach(from)
  if (!(start > 0)) return spacing
  const next = Math.min(Math.max((spacing * reach(to)) / start, SPACING.min), SPACING.max)
  return Math.round(next * 100) / 100
}

// matomezu の鳥の影絵（93 × 73。目と嘴を抜いた形）
const BIRD =
  "M52 0H51V3H50V5H49L48 11H47V13H46L45 19H44V15H45V13H46V9H47L48 4H49V1H48V4H47V6H46V9H45V12H44L43 17H41L37 12H35V11H33V10H30V9H16V10H13V11L9 12V13L2 19L1 24H0V35H1L2 39L4 40V42H3L2 45H1V49H0V56H1L2 60H5L9 65H10V64H13V63H15V62H18V63L22 64V66H23V64H33V63H36V62H39V63L44 66V65L48 64L51 60H54V59L56 58L55 48H54L53 44L50 42L51 39H52V37H53L54 30H53L52 28H46V24L55 26L56 28H58L59 30H61L62 32H64V33L67 34V35H70V36H73V37H83V36H85V34L81 31V29H80V27H79V25H78L77 22H78L79 20H82V19H84V18L90 16V15L93 13V12H89V11L84 10V9L81 8L78 4H76V3H74V2H72V1H63V2H59V3H53ZM34 25L39 26V27L41 28V30H42V33H41V30H40L39 28H35V29L33 30V36H34L35 38H37V39H33V38H31V36H30L29 42H28L27 45L25 51H24V52L21 51L20 46H19V43H18V40H17V34H18L19 32H21V31H27V32L30 34V29H31V27H33ZM8 26H14V27L16 28V30H17V31H16L15 29L11 28V29L8 31V36L9 38L13 39V40L8 39V38L6 37V35H5V30H6V28H7ZM38 30H39V32H38H37ZM13 31H15V32H14V33H13ZM22 66H21V70H20L19 72L22 71ZM45 67H44V71H45ZM8 68H7V70H9L10 72H14H15V71H10ZM30 69H29V71H30L31 73H34H35V72H31ZM17 72H16V73H18H19V72Z"

export const PATTERN_ARCS = kit.defineEnumValue({
  id: "pattern-arcs",
  enum: PATTERN.id,
  title: "Arcs",
  aiDescription: "Concentric arcs around the corner chosen by corner.",
  data: { draw: "arcs" },
})

export const PATTERN_DOTS = kit.defineEnumValue({
  id: "pattern-dots",
  enum: PATTERN.id,
  title: "Dots",
  aiDescription: "Dots in a grid (the default).",
  data: { draw: "tile", tile: { w: 16, h: 16, marks: [{ d: "M5 8a3 3 0 1 0 6 0a3 3 0 1 0-6 0", paint: "fill" }] } },
})

export const PATTERN_STRIPES = kit.defineEnumValue({
  id: "pattern-stripes",
  enum: PATTERN.id,
  title: "Stripes",
  aiDescription: "Diagonal stripes.",
  data: { draw: "tile", tile: { w: 18, h: 18, angle: 45, marks: [{ d: "M0 0h6v18h-6z", paint: "fill" }] } },
})

export const PATTERN_WAVES = kit.defineEnumValue({
  id: "pattern-waves",
  enum: PATTERN.id,
  title: "Waves",
  aiDescription: "Rows of wavy lines.",
  data: { draw: "tile", tile: { w: 36, h: 18, marks: [{ d: "M0 9q9-6 18 0t18 0", paint: "stroke" }] } },
})

export const PATTERN_GRID = kit.defineEnumValue({
  id: "pattern-grid",
  enum: PATTERN.id,
  title: "Grid",
  aiDescription: "A grid of thin lines, like graph paper.",
  data: { draw: "tile", tile: { w: 20, h: 20, marks: [{ d: "M20 0V20H0", paint: "stroke", width: 1 }] } },
})

export const PATTERN_SOLID = kit.defineEnumValue({
  id: "pattern-solid",
  enum: PATTERN.id,
  title: "Solid",
  aiDescription: "Filled with the color all over (spacing does not apply).",
  data: { draw: "solid" },
})

export const PATTERN_GRADIENT = kit.defineEnumValue({
  id: "pattern-gradient",
  enum: PATTERN.id,
  title: "Gradient",
  aiDescription: "The color at from, fading out toward to (spacing and corner do not apply).",
  data: { draw: "gradient" },
})

export const PATTERN_SEIGAIHA = kit.defineEnumValue({
  id: "pattern-seigaiha",
  enum: PATTERN.id,
  title: "Seigaiha",
  aiDescription: "Seigaiha, the Japanese pattern of overlapping waves drawn as rows of concentric half circles.",
  data: {
    draw: "tile",
    tile: {
      w: 40,
      h: 20,
      marks: [
        {
          // 下の段の波が上の段に重なる（隠れる所は描かない）
          d: "M2.58 0.17A20 20 0 0 1 37.42 0.17M8.56 1.93A14 14 0 0 1 31.44 1.93M13.54 5.28A8 8 0 0 1 26.46 5.28M-17.42 10.17A20 20 0 0 1 17.42 10.17M-11.44 11.93A14 14 0 0 1 11.44 11.93M-6.46 15.28A8 8 0 0 1 6.46 15.28M22.58 10.17A20 20 0 0 1 57.42 10.17M28.56 11.93A14 14 0 0 1 51.44 11.93M33.54 15.28A8 8 0 0 1 46.46 15.28M2.58 20.17A20 20 0 0 1 37.42 20.17M8.56 21.93A14 14 0 0 1 31.44 21.93",
          paint: "stroke",
        },
      ],
    },
  },
})

export const PATTERN_LEAVES = kit.defineEnumValue({
  id: "pattern-leaves",
  enum: PATTERN.id,
  title: "Leaves",
  aiDescription: "Scattered leaves.",
  data: {
    draw: "tile",
    tile: {
      w: 50,
      h: 46,
      marks: [{ d: "M8 30c4-14 16-20 24-20c0 10-8 22-24 20zM8 30l20-16", paint: "stroke", width: 1.5 }],
    },
  },
})

export const PATTERN_ASANOHA = kit.defineEnumValue({
  id: "pattern-asanoha",
  enum: PATTERN.id,
  title: "Asanoha",
  aiDescription: "Asanoha, the Japanese hemp-leaf pattern of six-pointed stars made of thin lines.",
  data: {
    draw: "tile",
    tile: {
      w: 36,
      h: 62,
      marks: [{ d: "M0 0L18 31L36 0M0 62L18 31L36 62M18 0V62M0 31H36M0 0L36 62M36 0L0 62", paint: "stroke", width: 1 }],
    },
  },
})

export const PATTERN_SNOW = kit.defineEnumValue({
  id: "pattern-snow",
  enum: PATTERN.id,
  title: "Snowflakes",
  aiDescription: "Scattered snowflakes.",
  data: {
    draw: "tile",
    tile: {
      w: 44,
      h: 44,
      marks: [{ d: "M14 4v20M5 9l18 10M5 19l18-10M34 26v14M28 29l12 8M28 37l12-8", paint: "stroke", width: 1.5 }],
    },
  },
})

export const PATTERN_NOTES = kit.defineEnumValue({
  id: "pattern-notes",
  enum: PATTERN.id,
  title: "Music notes",
  aiDescription: "Scattered music notes.",
  data: {
    draw: "tile",
    tile: {
      w: 48,
      h: 48,
      marks: [
        { d: "M5 20a5 3.5 0 1 0 10 0a5 3.5 0 1 0-10 0M29 40a5 3.5 0 1 0 10 0a5 3.5 0 1 0-10 0", paint: "fill" },
        { d: "M14 20V4l8 4M38 40V26", paint: "stroke" },
      ],
    },
  },
})

export const PATTERN_BIRDS = kit.defineEnumValue({
  id: "pattern-birds",
  enum: PATTERN.id,
  title: "Birds",
  aiDescription: "Scattered silhouettes of the matomezu bird.",
  data: {
    draw: "tile",
    tile: {
      w: 96,
      h: 80,
      marks: [
        { d: BIRD, paint: "fill", evenOdd: true, at: { x: 6, y: 8, scale: 0.34 } },
        { d: BIRD, paint: "fill", evenOdd: true, at: { x: 54, y: 46, scale: 0.34 } },
      ],
    },
  },
})

export const PATTERN_VALUES = [
  PATTERN_ARCS,
  PATTERN_DOTS,
  PATTERN_STRIPES,
  PATTERN_WAVES,
  PATTERN_GRID,
  PATTERN_SOLID,
  PATTERN_GRADIENT,
  PATTERN_SEIGAIHA,
  PATTERN_LEAVES,
  PATTERN_ASANOHA,
  PATTERN_SNOW,
  PATTERN_NOTES,
  PATTERN_BIRDS,
] as const

// 模様の値の id（無ければ点）の描き方。機能台帳に無い値か、data が形に合わなければ無い（枠だけを描く）
export function patternDataOf(
  catalog: Pick<CoreCatalog, "enumValues" | "enums">,
  id: string | undefined,
): PatternData | undefined {
  const value = enumValuesOf(catalog, PATTERN.id).find(v => v.id === (id ?? PATTERN_DOTS.id))
  const data = PATTERN.value.safeParse(value?.data)
  return data.success ? data.data : undefined
}
