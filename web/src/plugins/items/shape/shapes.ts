// 形のアイテム: キャプションを 1 行持つ、輪郭の違う形（角丸・ひし形・平行四辺形とその逆・台形とその逆・六角形・円・星形・番号の丸）。
// 向きが逆の形は、反転の項目ではなく別のアイテムにする。本文は持たない。大きさの決まりは箱と同じ（w・h を利用者が変える）。
// 項目はキャプションと寄せ・色（代表色の名前か #rrggbb）。台形とその逆・星形・番号の丸のほかは、字の置き場（中か、形のすぐ下の外）と外のときの形の大きさも持つ。個別のテーマは持たない（いつもページのテーマで描く）。台形とその逆は向きも持つ（turnable）。テーマキーは形で共通の 1 組（番号の丸は自分の塗りと字の組も）。
// 置くときは形ごとの追加のダイアログでキャプションと色を聞いてから置き、中身は 1 つの編集のダイアログで変える
import { z } from "zod"
import type { CoreCatalog, ItemPage, ShapeAddArgs, ShapeData, ShapeEditArgs } from "../../../plugin-api"
import { SHOWN_KINDS } from "../../../plugin-api"
import {
  AlignSchema,
  ColorSchema,
  FigureSizeSchema,
  figureSized,
  minWrap,
  NO_FIGURE,
  NOT_TRUNCATED,
  pageContext,
  richText,
  type SettingReader,
  TEXT_LOOK,
} from "../../base"
import { kit } from "./kit"
import type { SHAPE_MESSAGES } from "./messages"
import { shapeMinimap } from "./minimap"
import type { ShapeKind } from "./outline"
import { SHAPE_RULES } from "./outline"
import { paintVars, shapeVars } from "./paint"
import { outsideLayout, placedWidth, SHAPE_MIN, shapeTruncated } from "./size"

export const SHAPE_FILL = { id: kit.name("shape-fill"), fallback: "fill" } as const
// 形で共通のテーマキー（プラグインが持つ）。番号の丸は、塗りと字を自分のテーマキーの組で描く（NUMBER_CIRCLE_TOKENS。paint.ts の shapeVars）
export const SHAPE_TOKENS = [
  SHAPE_FILL,
  {
    id: kit.name("shape-line"),
    value: "#cdcdd6",
    themeValues: {
      "@matomezu/base:calm": { light: "#94b9c2", dark: "#447687" },
      "@matomezu/base:letterpress": { light: "#493e34", dark: "#d9c7aa" },
      "@matomezu/base:fruit": "transparent",
    },
  }, // 輪郭の線
  { id: kit.name("shape-text"), fallback: "text" },
  {
    id: kit.name("shape-shadow"),
    value: "drop-shadow(0 1px 3px rgba(0, 0, 0, 0.14))",
    shades: "one",
    themeValues: {
      "@matomezu/base:calm": "drop-shadow(0 1px 2px rgba(16, 35, 55, 0.15))",
      "@matomezu/base:letterpress": "none",
      "@matomezu/base:fruit": "none",
    },
  }, // 影（CSS の filter の値）
] as const

// 番号の丸のテーマキー（番号の丸のアイテムが持つ）
const NUMBER_CIRCLE_TOKENS = [
  { id: "number-circle-fill", fallback: "accent" }, // 塗りと輪郭
  { id: "number-circle-text", fallback: "paper" }, // 字（塗りの上で読める紙の色）
] as const

const ShapePropsSchema = z.strictObject({
  caption: richText("Caption, one line drawn in bold.", "rich").default(""),
  captionAlign: AlignSchema.default("center"),
  color: ColorSchema.optional(), // 塗りの色（代表色の名前か #rrggbb。無ければテーマの塗り）
})

// 星形の項目: ほかの形の項目から寄せを除き（字はいつも真ん中）、字の大きさ captionSize を足す（星の大きさとは別に変える）
export const CAPTION_SIZE = { min: 6, max: 200 } as const
const StarPropsSchema = ShapePropsSchema.omit({ captionAlign: true }).extend({
  captionSize: z
    .number()
    .min(CAPTION_SIZE.min)
    .max(CAPTION_SIZE.max)
    .optional()
    .describe(`The caption's size in pixels. Without it, ${TEXT_LOOK.caption.size}`),
})

// 番号の丸の項目: キャプションの説明に、空で置けば次の番号が入る事を足す（startProps）
const NumberCirclePropsSchema = ShapePropsSchema.extend({
  caption: richText(
    "Caption, one line drawn in bold. Placed with it empty, it is the largest number among the number circles of the same lineup plus 1.",
    "rich",
  ).default(""),
})

// 字を外に出せる形の項目: ほかの形の項目に、字の置き場 captionPlace（inside は形の中に 1 行、outside は形のすぐ下に折り返して置く）と、
// 外のときの形の大きさ figure を足す（外のときは、データの w がテキスト最大幅で、枠は字と形に合わせて狭まる。寄せは形と字を一緒に寄せる）
const PlaceablePropsSchema = ShapePropsSchema.extend({
  captionPlace: z
    .enum(["inside", "outside"])
    .default("inside")
    .describe(
      "Where the caption goes: inside the shape on one line, or outside right under the shape, wrapped. Outside, the shape is drawn at the size figure, and w is the widest the caption may be (resize's figureW and figureH change figure). Outside, captionAlign moves the shape and the caption together: left lines up their left edges, right their right edges.",
    ),
  figure: FigureSizeSchema.optional(),
})
type PlaceableProps = z.output<typeof PlaceablePropsSchema>

// 回せる形（台形とその逆）の項目: ほかの形の項目に、向き turned（true なら反時計回りに 90 度回した横向き。文字も縦になる）を足す
const TurnablePropsSchema = ShapePropsSchema.extend({ turned: z.boolean().default(false) })

// タイプが回せる形に渡す指定（ItemOptionTable）。turned はそのブックで回せる形を横向きにするか（setting はそのページで効いている設定の値）。
// 追加のダイアログが最初に選ぶ向きと、形をブックに合わせるとき（adapt）の向きに使う
export interface ShapeOptions {
  turned?(setting: SettingReader): boolean
}

// AI に見せる描いた色（ビューの CSS と同じ変数。色を当てたときの上書きは paint.ts）
const SHAPE_AI_PAINT = {
  roles: { fill: "var(--shape-fill)", text: "var(--shape-text)", line: "var(--shape-line)" },
  vars: (s: { props: { color?: string } }) => paintVars(s.props.color),
}

// 番号の丸の AI に見せる描いた色（自分の組の塗りと字。色を当てれば、ほかの形と同じく上書きする）
const NUMBER_CIRCLE_AI_PAINT = {
  roles: SHAPE_AI_PAINT.roles,
  vars: (s: { props: { color?: string } }) => shapeVars("number-circle", s.props.color),
}

// 回せる形 item を、ページ page に置くときの最初の向き（タイプの指定 ShapeOptions の turned。ページの設定で決める）
export function startTurned(catalog: CoreCatalog, page: ItemPage, item: string): boolean {
  const options = catalog.pageTypes.get(page.type)?.items.options as Record<string, ShapeOptions> | undefined
  return options?.[item]?.turned?.(pageContext(catalog, page).setting) ?? false
}

// 編集のダイアログ（どの形も同じ）
export const SHAPE_EDIT_DIALOG = kit.defineDialogWith<ShapeEditArgs>()({
  id: "shape-edit",
  title: "Edit shape",
  content: a => ({ kind: SHOWN_KINDS.item, id: a.item, page: a.page }),
  edits: a => [a.item],
})

// 形の追加のダイアログ（置く形はダイアログで決まっているので、形ごとに 1 つ。name-add）
const shapeAddDialog = <const Id extends string>(name: Id) =>
  kit.defineDialogWith<ShapeAddArgs>()({
    id: `${name}-add`,
    title: "Add shape",
    content: a => ({ kind: SHOWN_KINDS.page, id: a.page }),
  })

// 形のケイパビリティ: つなげる・大きさを変えられる・形だけの並び（slide）にも置ける（回せない）
const SHAPE_CAPABILITIES = ["connectable", "resizable", "@matomezu/slide:on-slide"] as const

// どの形の定義にも共にある項目: 形のケイパビリティと、slide で中身ごと拡大して描ける（星形は除く）。キャプションは caption、道具箱はパネル
const SHAPE_COMMON = {
  kind: "shape",
  version: 1,
  capabilities: [...SHAPE_CAPABILITIES, "@matomezu/slide:scales"],
  captionProp: "caption",
  toolbox: "panel",
} as const

// 形 1 つの定義と、その追加のダイアログ
function shape<const Id extends string, const Title extends keyof typeof SHAPE_MESSAGES & string>(
  name: Id,
  kind: ShapeKind,
  title: Title,
  family?: keyof typeof SHAPE_MESSAGES & string, // 向きが逆の形の仲間の名前（base の familyTitle）
) {
  const add = shapeAddDialog(name)
  const rule = SHAPE_RULES[kind]
  type Placed = { x: number; y: number; w?: number; h?: number; props: PlaceableProps }
  const outside = (s: Placed) => s.props.captionPlace === "outside"
  const sizeOf = (s: Placed) =>
    outside(s) ? outsideLayout(kind, s).size : { w: s.w ?? placedWidth(kind, s.props.caption), h: s.h ?? rule.size.h }
  // 項目を変えたあとの形: 字の置き場を変えたら、形の大きさと置き場を保つ（中から外は、前の形の大きさをピクトの大きさに、前の幅をテキスト最大幅にし、
  // 外から中は、前のピクトの大きさを形の大きさにする）。中ではピクトの大きさを持たない。ほかは、データに持つ w・h を sizeOf の大きさに写す（紙の決まりの整え）
  const placeSettled = <S extends Placed>(s: S, before: Placed | undefined): S => {
    const was = before ? outside(before) : outside(s)
    if (!outside(s)) {
      const { figure: _, ...props } = s.props
      if (!was || !before) return fitted({ ...s, props: props as PlaceableProps })
      const f = outsideLayout(kind, before).figure
      return { ...s, props, x: before.x + f.x, y: before.y + f.y, w: f.w, h: f.h }
    }
    if (was || !before) return fitted(s)
    const b = sizeOf(before)
    const next = { ...s, w: b.w, props: { ...s.props, figure: s.props.figure ?? figureSized(b) } }
    const f = outsideLayout(kind, next).figure
    return fitted({ ...next, x: before.x - f.x, y: before.y - f.y })
  }
  const fitted = <S extends Placed>(s: S): S => {
    if (s.w === undefined && s.h === undefined) return s
    const size = sizeOf(s)
    return { ...s, ...(s.w !== undefined && { w: size.w }), ...(s.h !== undefined && { h: size.h }) }
  }
  const item = kit.defineShape({
    id: `shape-${name}`,
    ...SHAPE_COMMON,
    title,
    ...(family ? { familyTitle: kit.message(family) } : {}),
    props: PlaceablePropsSchema,
    size: rule.size,
    min: SHAPE_MIN,
    ports: rule.ports,
    sizeOf,
    // 外のときは、キャプションで幅を広げず（折り返す）、行が増えたら縦に広げる
    captionWidth: s => (outside(s) ? minWrap(s.props.figure ?? rule.size) : placedWidth(kind, s.props.caption)),
    captionHeight: s => (outside(s) ? sizeOf(s).h : null),
    truncatedOf: (s, size) => (outside(s) ? NOT_TRUNCATED : shapeTruncated(kind, size, false, s.props.caption)),
    // 外のときは、形がピクト（線は形の輪郭につなぎ、つまみで形の大きさを変える）
    figureOf: s => {
      if (!outside(s)) return NO_FIGURE
      const { figure, align } = outsideLayout(kind, s)
      return { rect: figure, align }
    },
    resizedFigure: (s, size) => (outside(s) ? { ...s, props: { ...s.props, figure: figureSized(size) } } : s),
    partRectsOf: s => {
      if (!outside(s)) return []
      const { text, lines } = outsideLayout(kind, s)
      return lines.length > 0 ? [{ part: "caption", rect: text }] : []
    },
    // AI に見せる語の途中の折り返しが見る、外に出したキャプションの描いた行（中のキャプションは 1 行で折り返さない）
    shownLinesOf: s => (outside(s) ? [{ part: "caption", lines: outsideLayout(kind, s).lines }] : []),
    settle: (s, before) => placeSettled(s, before),
    minimap: (s, r) => {
      if (!outside(s)) return shapeMinimap(kind, r)
      const f = outsideLayout(kind, s).figure
      return shapeMinimap(kind, { x: r.x + f.x, y: r.y + f.y, w: f.w, h: f.h })
    },
    dialogs: { add: add.id, edit: SHAPE_EDIT_DIALOG.id },
    aiPaint: SHAPE_AI_PAINT,
    tokens: [],
  })
  return { item, add, kind, placeable: true as const }
}

// 回せる形 1 つの定義と、その追加のダイアログ。横向きなら回した輪郭とつなぎ口で、置いたときの大きさは縦と横を入れ替える
// （キャプションは縦に並ぶので、キャプションでは縦に広げる）。向きを変えたら（項目を変えたとき・ブックに合わせたとき）、幅と高さを入れ替える
function turnable<const Id extends string, const Title extends keyof typeof SHAPE_MESSAGES & string>(
  name: Id,
  kind: "trapezoid" | "trapezoid-reversed",
  title: Title,
) {
  const family = "Trapezoid"
  const add = shapeAddDialog(name)
  const rule = SHAPE_RULES[kind]
  // 回せる形（outline.ts の turned を持つ形）だけを渡す
  const turned = rule.turned as NonNullable<typeof rule.turned>
  type Placed = { w?: number; h?: number; props: z.output<typeof TurnablePropsSchema> }
  const sizeOf = (s: Placed) => {
    const w = s.w ?? (s.props.turned ? rule.size.h : placedWidth(kind, s.props.caption))
    const h = s.h ?? (s.props.turned ? placedWidth(kind, s.props.caption) : rule.size.h)
    return { w, h }
  }
  // 向きを変えた形: 前の形 before と向きが違えば、幅と高さを入れ替える
  const reshaped = <S extends Placed>(next: S, before: Placed): S => {
    if (next.props.turned === before.props.turned) return next
    const { w, h } = sizeOf(before)
    return { ...next, w: h, h: w }
  }
  const item = kit.defineShape({
    id: `shape-${name}`,
    ...SHAPE_COMMON,
    title,
    familyTitle: kit.message(family),
    props: TurnablePropsSchema,
    size: rule.size,
    min: { w: SHAPE_MIN.h, h: SHAPE_MIN.h }, // 縦向きでも横向きでも、キャプション 1 行の高さまで
    ports: rule.ports,
    portsOf: s => (s.props.turned ? turned.ports : rule.ports),
    sizeOf,
    // 横向きはキャプションが縦に並ぶので、見える幅は一番小さい幅、見える高さがキャプションで決まる
    captionWidth: s => (s.props.turned ? SHAPE_MIN.h : placedWidth(kind, s.props.caption)),
    captionHeight: s => (s.props.turned ? placedWidth(kind, s.props.caption) : null),
    truncatedOf: (s, size) => shapeTruncated(kind, size, s.props.turned, s.props.caption),
    settle: (s, before) => (before ? reshaped(s, before) : s),
    adapt: (s, option, setting) => {
      const want = (option as ShapeOptions | undefined)?.turned?.(setting) ?? false
      return s.props.turned === want ? s : reshaped({ ...s, props: { ...s.props, turned: want } }, s)
    },
    minimap: (s, r) => shapeMinimap(kind, r, s.props.turned),
    dialogs: { add: add.id, edit: SHAPE_EDIT_DIALOG.id },
    aiPaint: SHAPE_AI_PAINT,
    tokens: [],
  })
  return { item, add, kind }
}

export const ROUNDED = shape("rounded", "rounded", "Rounded")
export const DIAMOND = shape("diamond", "diamond", "Diamond")
export const PARALLELOGRAM = shape("parallelogram", "parallelogram", "Parallelogram", "Parallelogram")
export const PARALLELOGRAM_REVERSED = shape(
  "parallelogram-reversed",
  "parallelogram-reversed",
  "Parallelogram (reversed)",
  "Parallelogram",
)
export const TRAPEZOID = turnable("trapezoid", "trapezoid", "Trapezoid")
export const TRAPEZOID_REVERSED = turnable("trapezoid-reversed", "trapezoid-reversed", "Trapezoid (reversed)")
export const HEXAGON = shape("hexagon", "hexagon", "Hexagon")
export const CIRCLE = shape("circle", "circle", "Circle")

// 星形: 星の大きさは字で伸ばさず（角のつまみで変える）、字の大きさ captionSize は別に変える。字は切らず、星の外へはみ出して描く
function star() {
  const add = shapeAddDialog("star")
  const rule = SHAPE_RULES.star
  const item = kit.defineShape({
    id: "shape-star",
    ...SHAPE_COMMON,
    capabilities: SHAPE_CAPABILITIES, // 星の大きさと字の大きさを別に変えるので、中身ごとは拡大しない
    title: "Star shape",
    props: StarPropsSchema,
    size: rule.size,
    min: STAR_MIN,
    ports: rule.ports,
    minimap: (_, r) => shapeMinimap("star", r),
    dialogs: { add: add.id, edit: SHAPE_EDIT_DIALOG.id },
    aiPaint: SHAPE_AI_PAINT,
    tokens: [],
  })
  return { item, add, kind: "star" as const }
}
const STAR_MIN = { w: 24, h: 24 }

// 番号の丸: 小さな丸に番号を 1 つ書く。幅と高さはいつも同じ（番号が切れない大きさまで、置いたときは字に合わせる）。
// 字を書かずに置くと、同じ並びの番号の丸の、数字だけのキャプションの一番大きい数 + 1 を入れる（startProps。写しを貼るときは振り直さない）
function numberCircle() {
  const add = shapeAddDialog("number-circle")
  const rule = SHAPE_RULES["number-circle"]
  const id = kit.name("shape-number-circle")
  const side = (caption: string) => placedWidth("number-circle", caption)
  const item = kit.defineShape({
    id: "shape-number-circle",
    ...SHAPE_COMMON,
    title: "Number circle",
    props: NumberCirclePropsSchema,
    size: rule.size,
    min: NUMBER_CIRCLE_MIN,
    ports: rule.ports,
    stretch: "ratio",
    sizeOf: s => {
      const d = s.w ?? side(s.props.caption)
      return { w: d, h: s.h ?? d }
    },
    captionWidth: s => side(s.props.caption),
    truncatedOf: (s, size) => shapeTruncated("number-circle", size, false, s.props.caption),
    startProps: (props, lineup) => (props.caption === "" ? { ...props, caption: nextNumber(id, lineup) } : props),
    minimap: (_, r) => shapeMinimap("number-circle", r),
    dialogs: { add: add.id, edit: SHAPE_EDIT_DIALOG.id },
    aiPaint: NUMBER_CIRCLE_AI_PAINT,
    tokens: NUMBER_CIRCLE_TOKENS,
  })
  return { item, add, kind: "number-circle" as const }
}
const NUMBER_CIRCLE_MIN = { w: 24, h: 24 }

// 並び lineup の番号の丸 item の、数字だけのキャプションの一番大きい数 + 1（無ければ 1）
function nextNumber(item: string, lineup: readonly ShapeData[]): string {
  const numbers = lineup
    .filter(s => s.item === item)
    .map(s => (s.props as { caption?: unknown }).caption)
    .filter((c): c is string => typeof c === "string" && /^\d+$/.test(c))
    .map(Number)
  return String(Math.max(0, ...numbers) + 1)
}

export const STAR = star()
export const NUMBER_CIRCLE = numberCircle()

export const SHAPES = [
  ROUNDED,
  DIAMOND,
  PARALLELOGRAM,
  PARALLELOGRAM_REVERSED,
  TRAPEZOID,
  TRAPEZOID_REVERSED,
  HEXAGON,
  CIRCLE,
  STAR,
  NUMBER_CIRCLE,
] as const

// 字の大きさを持つ形（字を切らずにはみ出す形。outline.ts の overflows）の id
export const SIZED_CAPTION: readonly string[] = SHAPES.filter(s => SHAPE_RULES[s.kind].overflows).map(s => s.item.id)

// 字の置き場（中・外）を変えられる形（shape で作った形。台形とその逆・星形・番号の丸は中だけ）の id
export const PLACEABLE: readonly string[] = SHAPES.filter(s => "placeable" in s).map(s => s.item.id)

// 回せる形（台形とその逆。outline.ts の turned を持つ形）の id
export const TURNABLE: readonly string[] = SHAPES.filter(s => SHAPE_RULES[s.kind].turned).map(s => s.item.id)
