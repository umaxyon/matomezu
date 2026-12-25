// 描画シェイプのアクション: 置く・動かす・大きさを変える・項目を変える・重ねを変える・消す。
// 対象はページの slide（形だけの並び。重ねの順）。ほかの形を押さず、紙の外に出てもよい（位置は紙の左上からの px で、負でもよい）。
// 位置と大きさは、書いたとおりに残る。アクションは形だけの並び（ページの slide）を持つタイプについて来る
import { z } from "zod"
import {
  type CoreCatalog,
  type Declined,
  type ItemPage,
  type PlacedShape,
  pageType,
  type ShapeData,
  shapeSchema,
  slideOf,
  slideShapeSchema,
} from "../../../plugin-api"
import { slideScaledOf } from "../../../plugin-api/builtin"
import {
  CANNOT_RESIZE,
  figureResizable,
  itemNotAllowedText,
  itemPropsArgsShape,
  mergedProps,
  NO_FIGURE,
  NO_SIZE,
  NO_TRUNCATED_FIX,
  nextItemId,
  pageArea,
  paperSize,
  placedSize,
  renewedIds,
  shapePropsArgsShape,
  sheetAt,
  sizedTo,
  slideFigureOf,
  slideFigureResized,
  slideOffsetOf,
  slidePlaceSize,
  slideResized,
  slideScaleOf,
  slideSettled,
  slideTooSmall,
  startPropsOf,
  stretchOf,
  writesSize,
} from "../../base"
import { ALIGN_TOS, ALIGNS, alignedBy, type Bounded, DIRECTIONS, distributedBy, spacedBy } from "./align"
import { withFrameFollowed } from "./frame-follow"
import { scalesText } from "./item-rules"
import { kit } from "./kit"
import { ORDERS } from "./order"
import { drawnBoundsOf, scaledFontSize, sizedShapes, unionOf } from "./rect"
import { BEHIND, CURVE } from "./slide"
import { DEFAULT_FONT_SIZE } from "./text-fit"

const ON_SLIDE = { slides: true } as const

type Shape = ShapeData<Record<string, unknown>>
const shapes = (page: ItemPage): Shape[] => slideOf(page) as unknown as Shape[]

// ページの slide を next にしたページ
const withSlide = (page: ItemPage, next: readonly Shape[]): ItemPage => ({
  ...page,
  slide: next as unknown as PlacedShape[],
})

// 形が、そのアイテムの定義の形（項目・最小の大きさ。拡大率を持つ形は、拡大率も）に合うか（どのページのタイプの slide に置くかは見ない）
export function fitsItem(catalog: CoreCatalog, shape: Shape): boolean {
  const def = catalog.items.get(shape.item)
  return def?.kind === "shape" && shapeSchema(def, undefined, shape.scale !== undefined).safeParse(shape).success
}

// 形が、ページ page の slide に置いた形として合うか（タイプの slide.scaled の形は拡大率を持ち、描く大きさも一番小さい大きさより小さくしない）
function fits(catalog: CoreCatalog, page: ItemPage, shape: Shape): boolean {
  const def = catalog.items.get(shape.item)
  return (
    def?.kind === "shape" &&
    slideShapeSchema(pageType(catalog, page.type), def).safeParse(shape).success &&
    (shape.scale === undefined || !slideTooSmall(catalog, shape as unknown as PlacedShape))
  )
}

// ページのタイプ type が、slide に置いたアイテム item を中身ごと拡大して描くなら、置いたときの拡大率（描かないなら undefined）
export const initialScaleOf = (catalog: CoreCatalog, type: string, item: string): number | undefined =>
  slideScaledOf(pageType(catalog, type), item)

// アイテム item を、ページ page のタイプが slide に置けるか
export const placeableOn = (catalog: CoreCatalog, page: ItemPage, item: string): boolean =>
  pageType(catalog, page.type).slide?.allowed.includes(item) ?? false

const round = (n: number): number => Math.round(n * 100) / 100

// 断り（返す値の形を Declined に決め、run の結果の型に undefined を混ぜない）
const refused = (declined: string): Declined => ({ declined })

// slide の形 id を f で置き換えたページ。形が無いか、f が null か、合わなければ断る
function change(
  catalog: CoreCatalog,
  page: ItemPage,
  id: string,
  f: (shape: Shape) => Shape | null,
): ItemPage | Declined {
  const now = shapes(page).find(s => s.id === id)
  if (!now) return refused(`there is no item ${id} on the page's slide`)
  const changed = f(now)
  if (!changed) return refused(`item ${id} has no size to change`)
  const next = withFrameFollowed(catalog, now as PlacedShape, changed as PlacedShape) as unknown as Shape
  if (!fits(catalog, page, next)) return refused(`the result does not fit the props of item ${id} (${now.item})`)
  return withSlide(
    page,
    shapes(page).map(s => (s.id === id ? next : s)),
  )
}

// 並び lineup の先頭に続く、最背面に入る形（印 BEHIND）の数
function behindCount(catalog: CoreCatalog, lineup: readonly Shape[]): number {
  const i = lineup.findIndex(s => {
    const def = catalog.items.get(s.item)
    return def?.kind !== "shape" || !def[BEHIND]
  })
  return i === -1 ? lineup.length : i
}

// ページ page の slide に形 shape を足したページ。最背面に入る形（印 BEHIND）は、並びの先頭に続く同じ印の形のすぐ後ろ（その中で一番前）に、ほかは末尾に
function withShapeAdded(catalog: CoreCatalog, page: ItemPage, shape: Shape): ItemPage {
  const now = shapes(page)
  const def = catalog.items.get(shape.item)
  const at = def?.kind === "shape" && def[BEHIND] ? behindCount(catalog, now) : now.length
  return withSlide(page, [...now.slice(0, at), shape, ...now.slice(at)])
}

// 置く。at は左上（紙の上の px。無ければ 0, 0）。w・h が無ければアイテムの置くときの大きさ。項目は、そのアイテムの項目の形で確かめる（置けるアイテムは、ページのタイプの slide.allowed）
export const SLIDE_PLACE = kit.defineAction({
  id: "slide-place",
  attach: ON_SLIDE,
  aiDescription:
    "Place an item on a page's slide with its top-left at at (in paper pixels from the paper's top-left; it may be negative or outside the paper, which only shows what is inside). Items on a slide never push each other and are not joined by lines. item is one the page type allows on its slide (such as a text frame with props.text, a free line with props.points as fractions of the frame, a straight line, an ellipse, a rectangle, or a scrap box), and props are that item's props (see actions for the item). w and h set the frame (without them, the item's own size: a text frame fits its text, and with w only it wraps the text in that width and takes the height the text needs); an item whose size comes from its props (a scrap box) takes no w or h. Some items (such as an art picture or a shape) are drawn enlarged with their content: they hold scale, how much the content is enlarged (the page type gives the starting scale, or give scale), and w and h are the enlarged frame (without them, the item's own size times scale; an art picture takes w only). Later items are drawn over earlier ones; an item placed behind the others (such as a pattern) goes behind all of them but the ones like it at the back. Returns the new item's id.",
  title: "Place on slide",
  target: "page",
  args: z.strictObject({
    item: z.string().min(1),
    props: z.record(z.string().min(1), z.unknown()).optional(),
    at: z.strictObject({ x: z.number(), y: z.number() }).optional(),
    w: z.number().positive().optional(),
    h: z.number().positive().optional(),
    scale: z.number().positive().optional(),
  }),
  // props の中の id の入る所は、置くアイテムの項目の形で辿る
  argsShapeFor: (args, catalog) => itemPropsArgsShape(catalog, args),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const shape = slidePlaced(ctx.catalog, page, args, ctx.newId, true)
    return "declined" in shape ? shape : { next: withShapeAdded(ctx.catalog, page, shape), result: { item: shape.id } }
  },
})

type PlaceArgs = z.infer<typeof SLIDE_PLACE.args>

// ページ page の slide に、引数 args で置く形（新しい id は newId から）。start なら、置くときの項目を並びを見て整える（定義の startProps）
function slidePlaced(
  catalog: CoreCatalog,
  page: ItemPage,
  args: PlaceArgs,
  newId: () => string,
  start: boolean,
): Shape | Declined {
  const def = catalog.items.get(args.item)
  if (def?.kind !== "shape" || !placeableOn(catalog, page, args.item))
    return refused(
      def?.kind !== "shape"
        ? `${args.item} is not an item drawn on a slide`
        : itemNotAllowedText(page.type, args.item, "slide"),
    )
  // 大きさが項目で決まる形（大きさを項目に写す形）は、w・h を受けず、書かない
  const writes = writesSize(catalog, args.item)
  if (writes && (args.w !== undefined || args.h !== undefined))
    return refused(`${args.item} takes its size from its props: give no w or h`)
  // 中身ごと拡大して描く形は、拡大率を持つ（無ければタイプの置いたときの拡大率）。w・h は拡大した外の大きさで、無ければアイテムの大きさに拡大率をかける
  const initial = initialScaleOf(catalog, page.type, args.item)
  if (args.scale !== undefined && initial === undefined)
    return refused(`${args.item} is not enlarged on this page's slide: give no scale`)
  const scale = args.scale ?? initial
  const parsed = def.props.safeParse(args.props ?? {})
  if (!parsed.success) return refused(`the props do not fit ${args.item} (see actions for the item)`)
  const size = slidePlaceSize(catalog, args.item, scale ?? 1)
  // 拡大して描く形のうち、幅だけを変える形（高さは中身から決まる）は、w だけを書く
  const widthOnly = scale !== undefined && stretchOf(catalog, args.item, "slide") === "width"
  const placed: Shape = {
    id: nextItemId(page, newId),
    x: args.at?.x ?? 0,
    y: args.at?.y ?? 0,
    item: args.item,
    ...(args.w === undefined || writes ? {} : { w: args.w }),
    ...(args.h === undefined || writes ? {} : { h: args.h }),
    ...(scale === undefined ? {} : { scale }),
    // 項目は、アイテムの項目の形で読んだ値（書いていない項目は既定の値）
    // 置くときの項目は、スライドの並びを見て整える（番号の丸の次の番号など。base の startPropsOf）。写しを貼るときは整えない
    props: start
      ? startPropsOf(catalog, args.item, parsed.data as Record<string, unknown>, shapes(page))
      : (parsed.data as Record<string, unknown>),
  }
  // 拡大する形は、拡大した大きさ。拡大しない形は、置いた大きさ（base の placedSize。文字枠なら字に寄せた大きさ）
  const own = scale !== undefined ? size : placedSize(catalog, placed as unknown as PlacedShape)
  const whole = own === NO_SIZE ? def.size : own
  const { scale: _scale, w: _w, h: _h, props, ...head } = placed
  // フィールドの並びは id・x・y・item・w・h・scale・props
  const shape: Shape = writes
    ? placed
    : {
        ...head,
        w: args.w ?? whole.w,
        ...(widthOnly ? {} : { h: args.h ?? whole.h }),
        ...(scale === undefined ? {} : { scale }),
        props,
      }
  if (!fits(catalog, page, shape)) return refused(`the props do not fit ${args.item} (see actions for the item)`)
  // Placing keeps the written size. Only a curve is settled here, so an open curve drops fill and a closed curve drops the end arrow
  return shape.item === CURVE.id && def.settle ? (def.settle(shape as ShapeData, undefined) as unknown as Shape) : shape
}

// 写しの形の並び（read_page が返す形。id は保たない）。ほかのフィールドは形の中身（リストの行など。形の定義の content。中の id も振り直す）
const PastedShapes = z.array(
  z
    .object({
      id: z.string().min(1).optional(),
      x: z.number(),
      y: z.number(),
      item: z.string().min(1),
      w: z.number().positive().optional(),
      h: z.number().positive().optional(),
      scale: z.number().positive().optional(),
      props: z.record(z.string().min(1), z.unknown()).optional(),
    })
    .catchall(z.unknown()),
)
type PastedShape = z.infer<typeof PastedShapes>[number]

// ページ page の slide に、写しの形 list を並びの順に足したページと、足した形の id（どれも新しい id）。
// どれか置けなければ断る。項目は写したまま（置くときの項目を整えない）
function pasted(
  catalog: CoreCatalog,
  page: ItemPage,
  list: readonly PastedShape[],
  newId: () => string,
): { next: ItemPage; items: string[] } | Declined {
  let next = page
  const items: string[] = []
  for (const { id: _id, x, y, w, h, scale, item, props, ...content } of list) {
    // 大きさが項目で決まる形は w・h を、拡大して描かない形は拡大率を落とす（写したページのタイプと違うときも貼れるよう）
    const size = writesSize(catalog, item) ? {} : { w, h }
    const scaled = initialScaleOf(catalog, next.type, item) === undefined ? {} : { scale }
    const placed = slidePlaced(catalog, next, { item, props, ...size, ...scaled, at: { x, y } }, newId, false)
    if ("declined" in placed) return placed
    // 中身は、中の id を振り直して足す（形の定義の content に無いフィールドは、形に合わず断る）
    const shape =
      Object.keys(content).length === 0
        ? placed
        : { ...placed, ...renewedIds(catalog, withShapeAdded(catalog, next, placed), content, newId) }
    if (!fits(catalog, next, shape)) return refused(`the props do not fit ${item} (see actions for the item)`)
    next = withShapeAdded(catalog, next, shape)
    items.push(shape.id)
  }
  return { next, items }
}

// 写しを貼る。形ごとに slide-place と同じに置くが、項目は写したまま（置くときの項目を整えない）。全部置けるときだけ置く
export const SLIDE_PASTE = kit.defineAction({
  id: "slide-paste",
  attach: ON_SLIDE,
  aiDescription:
    "Paste copied items onto a page's slide: shapes is the items' data as read_page returns it (id, x, y, item, w, h, scale, props, and the content an item holds, such as a list's rows in children; the ids are not kept: every pasted item and row gets a new id; w and h of an item whose size comes from its props, and scale of an item this page's slide does not enlarge, are left out). Each goes with its top-left at its x and y, as slide-place places it, but its props are kept as copied (an empty number circle stays empty, not given the next number). They are drawn over the items already there, in the order given (an item placed behind the others, such as a pattern, goes behind as slide-place puts it). If any of them cannot be placed, nothing is pasted. Returns the new items' ids (items), in the same order.",
  title: "Paste on slide",
  target: "page",
  args: z.strictObject({ shapes: PastedShapes.min(1) }),
  // 写しの中の id の入る所は、形のアイテムの項目の形で辿る
  argsShapeFor: (_, catalog) => z.looseObject({ shapes: z.array(shapePropsArgsShape(catalog)) }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const done = pasted(ctx.catalog, page, args.shapes, ctx.newId)
    return "declined" in done ? done : { next: done.next, result: { items: done.items } }
  },
})

// 動かす。at は左上（紙の上の px）
export const SLIDE_MOVE = kit.defineAction({
  id: "slide-move",
  attach: ON_SLIDE,
  aiDescription:
    "Move a slide item so its top-left is at at (paper pixels; may be outside the paper). Nothing else moves (a callout with tailFixed keeps its tail's tip where it is on the paper).",
  title: "Move on slide",
  target: "page",
  args: z.strictObject({
    item: z.string().min(1),
    at: z.strictObject({ x: z.number(), y: z.number() }),
  }),
  permissionScope: { item: "item" },
  run: (page, args, ctx) => {
    const next = change(ctx.catalog, page, args.item, s => ({ ...s, x: args.at.x, y: args.at.y }))
    return "declined" in next ? next : { next, result: {} }
  },
})

// 大きさを変える。w か h の一方だけ書けば、もう一方は今のまま。at を書けば左上もその場所にする（左や上の辺を引いたとき）。withContent なら中身も幅の倍率で拡大する（文字枠の文字の大きさと、拡大率を持つ形の拡大率）。
// figureW・figureH は、ピクトを持つ形の絵の描いた大きさ（拡大率をかけた大きさ。枠の真ん中と上を保ち、at を書けばその左上）。w・h も書けば、絵を変えてから枠を変える
export const SLIDE_RESIZE = kit.defineAction({
  id: "slide-resize",
  attach: ON_SLIDE,
  aiDescription:
    "Change a slide item's frame: w and/or h in pixels (the top-left stays, or moves to at). withContent: true also enlarges the content by the width's change: a text frame's fontSize (a margin given by pad stays), or the scale of an item that holds scale (its height follows the width). Without it only the frame changes: the text wraps again, and an item that holds scale is drawn again at the frame's size divided by scale. For an item with its caption under its picture (as read_page's placed tells by figure), w is the widest its caption may be, and figureW and figureH change the picture's size as drawn (width and height apart; the item keeps its middle and its top, or moves to at).",
  title: "Resize on slide",
  target: "page",
  args: z.strictObject({
    item: z.string().min(1),
    w: z.number().positive().optional(),
    h: z.number().positive().optional(),
    at: z.strictObject({ x: z.number(), y: z.number() }).optional(),
    withContent: z.boolean().optional(),
    figureW: z.number().positive().optional(),
    figureH: z.number().positive().optional(),
  }),
  permissionScope: { item: "item" },
  // 文字の切れた形の枠を、全部を出すのに要る大きさにする（base の、AI に見せる切れ。要る大きさは拡大率をかけた外の大きさ）。高さが幅で決まる形は、幅だけを変える
  truncatedFix: (catalog, item, { w, h }) => {
    const stretch = stretchOf(catalog, item.item, "slide")
    const tall = stretch === "width" || stretch === "ratio" ? undefined : h
    if (w === undefined && tall === undefined) return NO_TRUNCATED_FIX
    return { item: item.id, ...(w !== undefined ? { w } : {}), ...(tall !== undefined ? { h: tall } : {}) }
  },
  run: (page, args, ctx) => {
    const figured = args.figureW !== undefined || args.figureH !== undefined
    if (args.w === undefined && args.h === undefined && !figured) return refused("give w or h")
    const target = shapes(page).find(s => s.id === args.item) as PlacedShape | undefined
    if (
      figured &&
      target &&
      (slideFigureOf(ctx.catalog, target) === NO_FIGURE || !figureResizable(ctx.catalog, target))
    )
      return refused(`${target.item} has no picture whose size can change: give w and h`)
    const next = change(ctx.catalog, page, args.item, was => {
      const s = figured ? figureArgs(ctx.catalog, was as PlacedShape, args) : was
      if (!s) return null
      if (args.w === undefined && args.h === undefined) return args.at ? { ...s, ...args.at } : s
      const sized = slideScaleOf(ctx.catalog, s as PlacedShape)
      if (sized === NO_SIZE) return null
      const now = sized.outer
      const at = { x: args.at?.x ?? s.x, y: args.at?.y ?? s.y }
      // 拡大率を持つ形は、中身ごと拡大するか、枠を変える
      if (s.scale !== undefined)
        return slideResized(
          ctx.catalog,
          { ...s, ...at } as PlacedShape,
          { w: args.w ?? now.w, h: args.h ?? now.h },
          args.withContent === true,
        ) as unknown as Shape
      // 大きさを項目に写す形は、項目に写す（w・h は書かない）
      if (writesSize(ctx.catalog, s.item))
        return {
          ...(sizedTo(ctx.catalog, s as PlacedShape, { w: args.w ?? now.w, h: args.h ?? now.h }) as Shape),
          ...at,
        }
      const oldW = now.w
      const oldH = now.h
      const w = args.w ?? oldW
      const h = args.h ?? oldH
      // 字を書くアイテム（文字枠・吹き出し）の文字の大きさ（無ければ既定の 24）を、幅の倍率で変える
      const scaled = args.withContent && scalesText(ctx.catalog, s.item) && oldW > 0
      const fontSize = typeof s.props.fontSize === "number" ? s.props.fontSize : DEFAULT_FONT_SIZE
      const props = scaled ? { ...s.props, fontSize: scaledFontSize(fontSize, w, oldW) } : s.props
      return { ...s, ...at, w: round(w), h: round(h), props }
    })
    return "declined" in next ? next : { next, result: {} }
  },
})

// 大きさを変えるアクションの、ピクトの大きさ（figureW・figureH。描いた大きさなので拡大率で割る）を変えた形。変えられなければ null
function figureArgs(
  catalog: CoreCatalog,
  s: PlacedShape,
  args: { figureW?: number | undefined; figureH?: number | undefined },
): Shape | null {
  const figure = slideFigureOf(catalog, s)
  if (figure === NO_FIGURE) return null
  const scale = s.scale ?? 1
  const size = { w: (args.figureW ?? figure.w) / scale, h: (args.figureH ?? figure.h) / scale }
  const next = slideFigureResized(catalog, s, { w: Math.round(size.w), h: Math.round(size.h) })
  return next === CANNOT_RESIZE ? null : (next as unknown as Shape)
}

// 項目を変える。null の項目は消す（既定に戻る）
export const SLIDE_UPDATE = kit.defineAction({
  id: "slide-update",
  attach: ON_SLIDE,
  aiDescription:
    "Change some props of a slide item (text, fontSize, color, points, rotation, ...). Props not given stay; a prop given as null is removed (back to its default). Refused when the result does not fit the item's props.",
  title: "Update on slide",
  target: "page",
  args: z.strictObject({
    item: z.string().min(1),
    props: z.record(z.string().min(1), z.unknown()),
  }),
  // props の中の id の入る所は、引数からはアイテムが決まらないので、どの形のアイテムの項目の形でも辿る
  argsShapeFor: (_, catalog) => shapePropsArgsShape(catalog),
  permissionScope: { item: "item" },
  run: (page, args, ctx) => {
    const next = change(ctx.catalog, page, args.item, s => {
      const props = mergedProps(s.props, args.props)
      return slideSettled(ctx.catalog, { ...s, props } as PlacedShape, s as PlacedShape) as Shape
    })
    return "declined" in next ? next : { next, result: {} }
  },
})

// 重ねを変える
export const SLIDE_REORDER = kit.defineAction({
  id: "slide-reorder",
  attach: ON_SLIDE,
  aiDescription:
    "Change where a slide item sits in the drawing order: front, back, forward or backward (one step). Later items are drawn over earlier ones.",
  title: "Reorder on slide",
  target: "page",
  args: z.strictObject({
    item: z.string().min(1),
    to: z.enum(ORDERS),
  }),
  permissionScope: { item: "item" },
  run: (page, args) => {
    const list = shapes(page)
    const from = list.findIndex(s => s.id === args.item)
    if (from < 0) return refused(`there is no item ${args.item} on the page's slide`)
    const last = list.length - 1
    const to = { front: last, back: 0, forward: Math.min(from + 1, last), backward: Math.max(from - 1, 0) }[args.to]
    if (to === from)
      return refused(
        `item ${args.item} is at the ${args.to === "front" || args.to === "forward" ? "front" : "back"} already`,
      )
    const rest = list.filter((_, i) => i !== from)
    const item = list[from] as Shape
    return { next: withSlide(page, [...rest.slice(0, to), item, ...rest.slice(to)]), result: {} }
  },
})

// 揃える・並べる物 ids の描いた外枠（同じ id が 2 度ある・slide に無い・大きさの無い物があれば断る）
function boundedOf(catalog: CoreCatalog, page: ItemPage, ids: readonly string[]): Bounded[] | Declined {
  const twice = ids.find((id, index) => ids.indexOf(id) !== index)
  if (twice) return refused(`item ${twice} is given twice`)
  const sized = new Map(sizedShapes(catalog, slideOf(page)).map(s => [s.id, s]))
  const bounded: Bounded[] = []
  for (const id of ids) {
    const shape = sized.get(id)
    if (!shape) return refused(`there is no item ${id} on the page's slide`)
    if (placedSize(catalog, shape) === NO_SIZE) return refused(`item ${id} has no size to line up`)
    bounded.push({ id, bounds: drawnBoundsOf(shape) })
  }
  return bounded
}

// 物ごとの動かす量 moves を足したページ。どれも動かなければ、ページをそのまま返す（何も変えず、画面の履歴の段も増えない）
function movedBy(catalog: CoreCatalog, page: ItemPage, moves: ReadonlyMap<string, { x: number; y: number }>): ItemPage {
  if ([...moves.values()].every(by => by.x === 0 && by.y === 0)) return page
  return withSlide(
    page,
    shapes(page).map(s => {
      const by = moves.get(s.id)
      if (!by) return s
      const moved = { ...s, x: round(s.x + by.x), y: round(s.y + by.y) }
      return withFrameFollowed(catalog, s as PlacedShape, moved as PlacedShape) as unknown as Shape
    }),
  )
}

// 紙の印刷区画のうち、四角 r（slide の座標）の中心がある物（slide の座標。可変ページでなければ紙。ページの印刷区画から外れていれば端の区画）
function sectionOf(catalog: CoreCatalog, page: ItemPage, r: { x: number; y: number; w: number; h: number }) {
  const paper = paperSize(catalog, page)
  const offset = slideOffsetOf(catalog, page)
  const center = { x: r.x + r.w / 2 + offset.x, y: r.y + r.h / 2 + offset.y }
  const at = sheetAt(center, paper, pageArea(catalog, page))
  return { x: at.column * paper.w - offset.x, y: at.row * paper.h - offset.y, ...paper }
}

const ItemsSchema = z.array(z.string().min(1))

// 揃える。基準は選んだ物の全体の外枠か、紙（可変ページでは、全体の外枠の中心がある印刷区画）
export const SLIDE_ALIGN = kit.defineAction({
  id: "slide-align",
  attach: ON_SLIDE,
  aiDescription:
    "Line up slide items on one side or center, moving each along one axis only (sizes and angles stay): left / center / right move them sideways, top / middle / bottom up or down. Each item is measured by the box it is drawn in (a rotated item, after rotation). to: items (the default) lines them up within the box around all of them (give 2 or more); paper, within the paper (on a page that grows, the print section holding the center of that box; give 1 or more). Not the flowchart's auto align.",
  title: "Align on slide",
  target: "page",
  args: z.strictObject({
    items: ItemsSchema.min(1),
    align: z.enum(ALIGNS),
    to: z.enum(ALIGN_TOS).optional(),
  }),
  permissionScope: { items: "items" },
  run: (page, args, ctx) => {
    const toPaper = args.to === "paper"
    if (!toPaper && args.items.length < 2) return refused("give 2 or more items (or to: paper)")
    const bounded = boundedOf(ctx.catalog, page, args.items)
    if ("declined" in bounded) return bounded
    const all = unionOf(bounded.map(b => b.bounds)) as NonNullable<ReturnType<typeof unionOf>>
    const to = toPaper ? sectionOf(ctx.catalog, page, all) : all
    return { next: movedBy(ctx.catalog, page, alignedBy(bounded, args.align, to)), result: {} }
  },
})

// 同じ間隔で並べる。両端の物は動かさない
export const SLIDE_DISTRIBUTE = kit.defineAction({
  id: "slide-distribute",
  attach: ON_SLIDE,
  aiDescription:
    "Space slide items evenly in a row (horizontal) or a column (vertical): the first and the last stay, and the ones between move so the gaps between neighbours are equal (they overlap when there is not room). Give 3 or more. The order is by each item's left (top for vertical) edge, then by the order given; each is measured by the box it is drawn in (a rotated item, after rotation). Only that axis moves. To set the gap yourself, use slide-space.",
  title: "Distribute on slide",
  target: "page",
  args: z.strictObject({
    items: ItemsSchema.min(3),
    direction: z.enum(DIRECTIONS),
  }),
  permissionScope: { items: "items" },
  run: (page, args, ctx) => {
    const bounded = boundedOf(ctx.catalog, page, args.items)
    if ("declined" in bounded) return bounded
    return { next: movedBy(ctx.catalog, page, distributedBy(bounded, args.direction)), result: {} }
  },
})

// 決めた空きで並べる。並びの最初の物は動かさない
export const SLIDE_SPACE = kit.defineAction({
  id: "slide-space",
  attach: ON_SLIDE,
  aiDescription:
    "Lay slide items in a row (horizontal) or a column (vertical) with gap pixels between neighbours: the first stays, and each next one is put gap after the one before it. Give 2 or more. The order is by each item's left (top for vertical) edge, then by the order given; each is measured by the box it is drawn in (a rotated item, after rotation). Only that axis moves: line them up on the other axis with slide-align.",
  title: "Space on slide",
  target: "page",
  args: z.strictObject({
    items: ItemsSchema.min(2),
    direction: z.enum(DIRECTIONS),
    gap: z.number().min(0),
  }),
  permissionScope: { items: "items" },
  run: (page, args, ctx) => {
    const bounded = boundedOf(ctx.catalog, page, args.items)
    if ("declined" in bounded) return bounded
    return { next: movedBy(ctx.catalog, page, spacedBy(bounded, args.direction, args.gap)), result: {} }
  },
})

// 消す
export const SLIDE_REMOVE = kit.defineAction({
  id: "slide-remove",
  attach: ON_SLIDE,
  aiDescription: "Remove an item from a page's slide.",
  title: "Remove from slide",
  target: "page",
  args: z.strictObject({ item: z.string().min(1) }),
  permissionScope: { item: "item" },
  run: (page, args) => {
    if (!shapes(page).some(s => s.id === args.item)) return refused(`there is no item ${args.item} on the page's slide`)
    return {
      next: withSlide(
        page,
        shapes(page).filter(s => s.id !== args.item),
      ),
      result: {},
    }
  },
})
