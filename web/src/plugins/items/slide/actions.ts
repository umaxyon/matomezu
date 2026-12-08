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
import {
  itemPropsArgsShape,
  NO_SIZE,
  NO_TRUNCATED_FIX,
  nextItemId,
  shapePropsArgsShape,
  sizedTo,
  slideResized,
  slideScaleOf,
  slideTooSmall,
  stretchOf,
  writesSize,
} from "../../base"
import { kit } from "./kit"
import { ORDERS } from "./order"
import { scaledFontSize } from "./rect"
import { DEFAULT_FONT_SIZE, TEXT_FRAME } from "./slide"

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
    !slideTooSmall(catalog, shape as unknown as PlacedShape)
  )
}

// ページのタイプ type が、slide に置いたアイテム item を中身ごと拡大して描くなら、置いたときの拡大率（描かないなら undefined）
export const initialScaleOf = (catalog: CoreCatalog, type: string, item: string): number | undefined =>
  pageType(catalog, type).slide?.scaled?.[item]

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
  const next = f(now)
  if (!next) return refused(`item ${id} has no size to change`)
  if (!fits(catalog, page, next)) return refused(`the result does not fit the props of item ${id} (${now.item})`)
  return withSlide(
    page,
    shapes(page).map(s => (s.id === id ? next : s)),
  )
}

// 置く。at は左上（紙の上の px。無ければ 0, 0）。w・h が無ければアイテムの置くときの大きさ。項目は、そのアイテムの項目の形で確かめる（置けるアイテムは、ページのタイプの slide.allowed）
export const SLIDE_PLACE = kit.defineAction({
  id: "slide-place",
  attach: ON_SLIDE,
  aiDescription:
    "Place an item on a page's slide with its top-left at at (in paper pixels from the paper's top-left; it may be negative or outside the paper, which only shows what is inside). Items on a slide never push each other and are not joined by lines. item is one the page type allows on its slide (such as a text frame with props.text, a free line with props.points as fractions of the frame, a straight line, an ellipse, a rectangle, or a scrap box), and props are that item's props (see actions for the item). w and h set the frame (without them, the item's own size); an item whose size comes from its props (a scrap box) takes no w or h. Some items (such as an art picture or a shape) are drawn enlarged with their content: they hold scale, how much the content is enlarged (the page type gives the starting scale, or give scale), and w and h are the enlarged frame (without them, the item's own size times scale; an art picture takes w only). Later items are drawn over earlier ones. Returns the new item's id.",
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
    const def = ctx.catalog.items.get(args.item)
    if (def?.kind !== "shape" || !placeableOn(ctx.catalog, page, args.item))
      return refused(
        def?.kind !== "shape"
          ? `${args.item} is not an item drawn on a slide`
          : `page type ${page.type} does not allow ${args.item} on its slide`,
      )
    // 大きさが項目で決まる形（大きさを項目に写す形）は、w・h を受けず、書かない
    const writes = writesSize(ctx.catalog, args.item)
    if (writes && (args.w !== undefined || args.h !== undefined))
      return refused(`${args.item} takes its size from its props: give no w or h`)
    // 中身ごと拡大して描く形は、拡大率を持つ（無ければタイプの置いたときの拡大率）。w・h は拡大した外の大きさで、無ければアイテムの大きさに拡大率をかける
    const initial = initialScaleOf(ctx.catalog, page.type, args.item)
    if (args.scale !== undefined && initial === undefined)
      return refused(`${args.item} is not enlarged on this page's slide: give no scale`)
    const scale = args.scale ?? initial
    const parsed = def.props.safeParse(args.props ?? {})
    if (!parsed.success) return refused(`the props do not fit ${args.item} (see actions for the item)`)
    const by = scale ?? 1
    // 拡大して描く形のうち、幅だけを変える形（高さは中身から決まる）は、w だけを書く
    const widthOnly = scale !== undefined && stretchOf(ctx.catalog, args.item) === "width"
    const shape: Shape = {
      id: nextItemId(page, ctx.newId),
      x: args.at?.x ?? 0,
      y: args.at?.y ?? 0,
      item: args.item,
      ...(writes
        ? {}
        : {
            w: args.w ?? round(def.size.w * by),
            ...(widthOnly ? {} : { h: args.h ?? round(def.size.h * by) }),
          }),
      ...(scale === undefined ? {} : { scale }),
      // 項目は、アイテムの項目の形で読んだ値（書いていない項目は既定の値）
      props: parsed.data as Record<string, unknown>,
    }
    if (!fits(ctx.catalog, page, shape)) return refused(`the props do not fit ${args.item} (see actions for the item)`)
    return { next: withSlide(page, [...shapes(page), shape]), result: { item: shape.id } }
  },
})

// 動かす。at は左上（紙の上の px）
export const SLIDE_MOVE = kit.defineAction({
  id: "slide-move",
  attach: ON_SLIDE,
  aiDescription:
    "Move a slide item so its top-left is at at (paper pixels; may be outside the paper). Nothing else moves.",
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

// 大きさを変える。w か h の一方だけ書けば、もう一方は今のまま。at を書けば左上もその場所にする（左や上の辺を引いたとき）。scale なら文字枠の文字の大きさも幅の倍率で変える（角のつまみ）
export const SLIDE_RESIZE = kit.defineAction({
  id: "slide-resize",
  attach: ON_SLIDE,
  aiDescription:
    "Change a slide item's frame: w and/or h in pixels (the top-left stays, or moves to at). withContent: true also enlarges the content by the width's change (a corner drag): a text frame's fontSize, or the scale of an item that holds scale (its height follows the width). Without it only the frame changes: the text wraps again, and an item that holds scale is drawn again at the frame's size divided by scale.",
  title: "Resize on slide",
  target: "page",
  args: z.strictObject({
    item: z.string().min(1),
    w: z.number().positive().optional(),
    h: z.number().positive().optional(),
    at: z.strictObject({ x: z.number(), y: z.number() }).optional(),
    withContent: z.boolean().optional(),
  }),
  permissionScope: { item: "item" },
  // 文字の切れた形の枠を、全部を出すのに要る大きさにする（base の、AI に見せる切れ。要る大きさは拡大率をかけた外の大きさ）。高さが幅で決まる形は、幅だけを変える
  truncatedFix: (catalog, item, { w, h }) => {
    const stretch = stretchOf(catalog, item.item)
    const tall = stretch === "width" || stretch === "ratio" ? undefined : h
    if (w === undefined && tall === undefined) return NO_TRUNCATED_FIX
    return { item: item.id, ...(w !== undefined ? { w } : {}), ...(tall !== undefined ? { h: tall } : {}) }
  },
  run: (page, args, ctx) => {
    if (args.w === undefined && args.h === undefined) return refused("give w or h")
    const next = change(ctx.catalog, page, args.item, s => {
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
      // 文字枠の文字の大きさ（無ければ既定の 24）を、幅の倍率で変える
      const scaled = args.withContent && s.item === TEXT_FRAME.id && oldW > 0
      const fontSize = typeof s.props.fontSize === "number" ? s.props.fontSize : DEFAULT_FONT_SIZE
      const props = scaled ? { ...s.props, fontSize: scaledFontSize(fontSize, w, oldW) } : s.props
      return { ...s, ...at, w: round(w), h: round(h), props }
    })
    return "declined" in next ? next : { next, result: {} }
  },
})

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
      const props = { ...s.props }
      for (const [k, v] of Object.entries(args.props)) {
        if (v === null) delete props[k]
        else props[k] = v
      }
      return { ...s, props }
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
