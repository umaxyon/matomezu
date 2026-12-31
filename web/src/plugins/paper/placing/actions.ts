// 紙のページにアイテムを置く・動かすアクション

import { z } from "zod"
import {
  type CoreCatalog,
  type Declined,
  type Editing,
  findShape,
  NO_ITEM,
  PAGE_ITSELF,
  type PlacedShape,
  type Point,
  replaceShape,
  type ShapeData,
  type ShapeParent,
  walkShapes,
} from "../../../plugin-api"
import {
  allowedItems,
  allRectsOf,
  CANNOT_PLACE,
  CANNOT_RESIZE,
  declined,
  edgesFit,
  figureResizable,
  figureResized,
  idsFilled,
  itemNotAllowedText,
  itemPropsArgsShape,
  NO_FIGURE,
  NO_SHAPE_DEF,
  NO_SIZE,
  NO_TRUNCATED_FIX,
  nextItemId,
  placeChild,
  placedItemsShapes,
  placedSize,
  placeItem,
  removeItems,
  replaceAnywhere,
  settledShape,
  shapeDefOf,
  shapeFigureOf,
  shapePropsArgsShape,
  shapeThemeFits,
  sizedTo,
  startPropsOf,
  stretchOf,
  tidyPage,
  widenForCaption,
} from "../../base"
import { kit } from "../kit"
import { pasted } from "./clip"
import { ancestorsOf, CROWD_AI, CrowdSchema, crowded, movedShapes, PointSchema } from "./crowd"
import { DIRS } from "./drag"
import { MOVABLE_TOGETHER, movableOrDeclined, moveItems } from "./items"
import {
  freeAt,
  HOLDS_CHILDREN,
  holdsChildren,
  isDeclined,
  parsePlaced,
  placedOrDeclined,
  triedAt,
} from "./place-target"
import { nests, prepareReparent, subtreeOf } from "./reparent"

// 定義オブジェクトの拡張ポイントに、紙のプラグインの id を頭に付けて書き足す項目:
// - in-place: 形をその場で書く（中身を形の上で書く）なら、その書き方。added は、置いた形を選んで始めるその場の編集の名前。
//   その場で書く形は、ダブルクリックで編集のダイアログを開かない（書き始めは形のビューが決める。ダイアログは右クリックの「設定」から）
declare module "../../../core/catalog" {
  interface ShapeItemExtras<D extends ShapeData = ShapeData> {
    "@matomezu/paper:in-place"?: { added: Exclude<Editing, "none"> }
  }
}

// アイテム item をその場で書くなら、その書き方（紙の in-place。その場で書かない形・形でないアイテムなら undefined）
export function inPlaceOf(catalog: CoreCatalog, item: string): { added: Exclude<Editing, "none"> } | undefined {
  const def = shapeDefOf(catalog, item)
  return def !== NO_SHAPE_DEF ? def[kit.name("in-place")] : undefined
}

// 置くアイテムは、ページのタイプが使えるアイテムだけ。項目は props（そのアイテムの項目の形で確かめる。書かなかった項目は既定。テーマはページのタイプが使えるものだけ。base の book-look/theme-types.ts）。
// w・h は大きさを変えられるアイテムの幅と高さ（無ければ、そのアイテムの定義が決める大きさ。データには決まった値を書く）
// 紙の上にアイテムを置くアクションは、紙のプレゼンテーションのタイプについて来る
const ON_PAPER = { presentations: [kit.name("paper")] }

export const ITEM_PLACE = kit.defineAction({
  id: "item-place",
  attach: ON_PAPER,
  aiDescription:
    "Place an item on a page with its top-left at at (in paper pixels). item is one of the items of the page's type (items of the page type, read with actions ids [the page type's id]). With parent (the id of a shape that can hold children: nests in its capabilities), the item becomes the parent's last child and at is from the parent's top-left; it goes in the parent's child area below its texts (moved there if at is left of or above it), and the parent grows to hold its children. Without at, it goes in the first free spot of the parent (or of the page): a grid from the top-left, left to right, then down. w and h set the size of an item that can be resized (resizable in its capabilities); without them it takes its own default size (see its props). content gives a shape what it holds besides its props (content of the item in actions, such as a box's blocks or a list's rows) as read_book shows it, leaving out the ids in it, which are given; its size comes from them as well. Coming within 8 pixels of another shape (shapes joined by some connectors keep further apart; see those connectors' actions) would move it: " +
    CROWD_AI +
    " Pushed shapes go right, or else down, or else shrink as they are pushed; a parent that grows pushes the page's shapes the same way. It is refused if it does not fit on the paper (on a variable page, the papers it has plus a blank one each way it grows; see page-add). Returns the new item's id and its at. To see where shapes are drawn (their size as drawn), read_page. The items, their props and sizes, the themes and the colors are in actions; a theme must be one its page's type lists (themes of the page type, read with actions ids [the page type's id]).",
  title: "Place item",
  target: "page",
  args: z.strictObject({
    item: z.string().min(1),
    at: PointSchema.optional(), // 左上（無ければ親かページの中の空き。base の freeSpotIn）
    parent: z.string().min(1).optional(), // 子にする親の形の id（親の左上から at に置く）
    crowd: CrowdSchema,
    w: z.number().optional(),
    h: z.number().optional(),
    props: z.record(z.string(), z.unknown()).optional(),
    // 中身（形の定義の content のフィールド。read_book のデータと同じ形で、中の id は省ける）
    content: z.record(z.string(), z.unknown()).optional(),
  }),
  // props と content の中の id の入る所は、置くアイテムの項目と中身の形で辿る
  argsShapeFor: (args, catalog) => itemPropsArgsShape(catalog, args),
  permissionScope: "page",
  run: (page, args, ctx) => {
    if (!allowedItems(ctx.catalog, page).includes(args.item))
      return { declined: itemNotAllowedText(page.type, args.item) }
    const props = ctx.catalog.items.get(args.item)?.props.safeParse(args.props ?? {})
    if (!props?.success) return { declined: `the props do not fit ${args.item} (see actions for the item)` }
    const def = shapeDefOf(ctx.catalog, args.item)
    const fields = def !== NO_SHAPE_DEF ? (def.content ?? {}) : {}
    const unknownField = Object.keys(args.content ?? {}).find(k => !Object.hasOwn(fields, k))
    if (unknownField !== undefined)
      return { declined: `${args.item} has no content ${unknownField} (see content in actions for the item)` }
    // 置くときの項目は、同じページの紙の形を見て整える（番号の丸の次の番号など。base の startPropsOf）
    const lineup = walkShapes(page).map(({ shape }) => shape)
    const start = startPropsOf(ctx.catalog, args.item, props.data, lineup)
    const id = nextItemId(page, ctx.newId)
    // 中身の id を省いた所には、ページの中と置く形の id に重ならない id を振る（中身の形は、形のデータの形で確かめる）
    const content = args.content ? idsFilled(z.object(fields), page, args.content, ctx.newId, [id]) : undefined
    const base = { id, item: args.item, x: 0, y: 0, props: start, ...content }
    // 大きさを w・h に持つ形か（大きさを項目に写す形〈定義の resizedTo〉は、w・h を書かない。大きさは項目から決まる）
    const resizable = def !== NO_SHAPE_DEF && def.capabilities.includes("resizable") && !def.resizedTo
    const parsed = placedOrDeclined(ctx.catalog, resizable && args.w !== undefined ? { ...base, w: args.w } : base)
    if (isDeclined(parsed)) return parsed
    // 置く形の中身を、形の定義の決まりで整える（base の settledShape。前の形は無い）
    const draft = settledShape(ctx.catalog, parsed)
    const size = placedSize(ctx.catalog, draft)
    const item =
      resizable && size !== NO_SIZE
        ? placedOrDeclined(ctx.catalog, { ...draft, w: size.w, h: args.h ?? size.h })
        : draft
    if (isDeclined(item)) return item
    const sized = placedSize(ctx.catalog, item)
    if (sized === NO_SIZE || !shapeThemeFits(ctx.catalog, page.type, item))
      return {
        declined:
          sized === NO_SIZE
            ? `${args.item} has no size to place`
            : `the theme in props is not one page type ${page.type} can use`,
      }
    const parent: ShapeParent = args.parent ?? PAGE_ITSELF // 引数に無ければ、ページそのもの
    const holds = holdsChildren(ctx.catalog, page, parent)
    if (holds !== HOLDS_CHILDREN) return holds
    const grows = new Set(parent === PAGE_ITSELF ? [] : [parent, ...ancestorsOf(page, parent)])
    // at に置いたページと、置いた形と、動いたほかの形
    const tryAt = (at: Point) => {
      const next =
        parent === PAGE_ITSELF
          ? placeItem(ctx.catalog, page, { ...item, ...at })
          : placeChild(ctx.catalog, page, parent, item, at)
      const placed = next !== CANNOT_PLACE ? findShape(next, item.id) : NO_ITEM
      return next !== CANNOT_PLACE && placed !== NO_ITEM
        ? { next, found: placed.shape, moved: movedShapes(ctx.catalog, page, next, new Set(), grows) }
        : null
    }
    const tried = triedAt(ctx.catalog, page, {
      parent,
      size: sized,
      at: args.at,
      push: args.crowd === "push",
      what: "it does",
      tryAt,
    })
    if (isDeclined(tried)) return tried
    return { next: tried.next, result: { item: item.id, at: { x: tried.found.x, y: tried.found.y } } }
  },
})

// コピーしたアイテム（写し）を貼る。写しはアイテムのデータそのもの（read_book が返す形と同じ）で、id は貼るときにページで重ならない新しい id に振り直す（子・中身・線の両端も）。
// 置き方は item-place と同じ（at は写しの範囲の左上。parent があれば親の左上から。無ければ最初の空き。crowd）
export const ITEM_PASTE = kit.defineAction({
  id: "item-paste",
  attach: ON_PAPER,
  aiDescription:
    "Paste copied items onto a page: shapes is the items' data as read_book returns it (each with its children and contents, x and y being the top-left on the paper where they were copied), connectors the lines joined to them (both ends among the shapes). Every id is made new, so the same items can be pasted again. The group's bounding box goes with its top-left at at (in paper pixels; from the parent's top-left with parent, the id of a shape that can hold children (nests in its capabilities), which the shapes become the last children of); the shapes keep their places relative to one another. Without at, it goes in the first free spot of the parent (or of the page). Items the page's type cannot place (those not in items of the page type), themes the page's type does not list, and items that cannot be copied are refused. Coming within 8 pixels of another shape would move it: " +
    CROWD_AI +
    " It is refused if it does not fit on the paper. Returns the new root shapes' ids (items) and the at it used.",
  title: "Paste items",
  target: "page",
  args: z.strictObject({
    parent: z.string().min(1).optional(),
    at: PointSchema.optional(),
    crowd: CrowdSchema,
    shapes: z.array(z.record(z.string(), z.unknown())).min(1),
    connectors: z.array(z.record(z.string(), z.unknown())).optional(),
  }),
  // 写しの中の id の入る所は、アイテムごとのデータの形で辿る
  argsShapeFor: (_, catalog) => {
    const placed = placedItemsShapes(catalog)
    return z.looseObject({ shapes: z.array(placed.shape), connectors: z.array(placed.connector) })
  },
  permissionScope: "page",
  run: (page, args, ctx) => {
    const done = pasted(ctx.catalog, page, ctx.newId, args)
    if ("declined" in done) return done
    return { next: done.next, result: { items: done.items, at: done.at } }
  },
})

// アイテムを by だけ動かす（items.ts の moveItems。1 つなら正面の相手と入れ替え・手前へ戻す、何個かならまとめて手前へ戻す）。収まらなければ断る
export const ITEM_MOVE = kit.defineAction({
  id: "item-move",
  attach: ON_PAPER,
  aiDescription:
    "Move items of a page by (x, y) paper pixels. To move siblings together into another container or out to the page, also give parent (container id or null for page). This keeps their spacing and refuses edge attachments. It is refused if any would leave the paper. An edge-attached shape moves alone along its parent's perimeter. Other children move inside their parent's child area (below its texts; it has no right or bottom edge, the parent grows to hold them and pushes the page's shapes). Items of the page and children, or children of different parents, are not moved together. Without crowd, it is refused unless the items end exactly where asked and no other shape moves (the refusal names the shapes in the way). With crowd \"push\" it moves as the screen's drag does: moving one shape at least half into the shape ahead of it swaps them; coming within 8 pixels of a shape otherwise stops it just before that shape.",
  title: "Move items",
  target: "page",
  args: z.strictObject({
    items: z.array(z.string().min(1)).min(1),
    by: PointSchema,
    parent: z.string().min(1).nullable().optional(),
    came: z.record(z.string(), z.enum(DIRS)).optional(), // ドラッグの通り道で覚えた、相手ごとの先端が来た向き（drag.ts）
    crowd: CrowdSchema, // push ならドラッグと同じ（入れ替え・手前で止める）。refuse なら、言われた所に着かない・ほかの形が動くとき断る
  }),
  permissionScope: { items: "items" },
  run: (page, args, ctx) => {
    const parent = args.parent ?? PAGE_ITSELF
    const group = args.parent === undefined ? null : prepareReparent(ctx.catalog, page, args.items, parent)
    if (args.parent !== undefined && !group)
      return declined("move siblings without edge attachments into a different container or out to the page")
    const next = group
      ? group.at({ x: group.origin.x + args.by.x, y: group.origin.y + args.by.y })
      : moveItems(ctx.catalog, page, args.items, args.by, args.came)
    if (next === CANNOT_PLACE) {
      const together = movableOrDeclined(ctx.catalog, page, args.items)
      return together === MOVABLE_TOGETHER ? declined("they do not fit on the paper there") : together
    }
    if (args.crowd === "push") return { next, result: {} }
    const before = allRectsOf(ctx.catalog, page)
    const after = allRectsOf(ctx.catalog, next)
    const free = subtreeOf(page, args.items)
    const short = args.items.filter(id => {
      const [was, now] = [before.get(id), after.get(id)]
      return !was || !now || now.x !== was.x + args.by.x || now.y !== was.y + args.by.y
    })
    const grows = new Set(args.items.flatMap(id => ancestorsOf(page, id)))
    if (parent !== PAGE_ITSELF) for (const id of [parent, ...ancestorsOf(page, parent)]) grows.add(id)
    const others = movedShapes(ctx.catalog, page, next, free, grows)
    if (others.length > 0) return { declined: `it would move ${others.join(", ")}` }
    if (short.length > 0)
      return { declined: `${short.join(", ")} would stop short of where asked: another shape is in the way` }
    return { next, result: {} }
  },
})

// 形を、子を持てる形の中へ移す・ページへ出す（付け替え）。紙の上の位置は変えず（at を渡せば、紙の上のそこへ）、子孫と、つながる線も一緒に移る。
// 中では、子の領域より左や上なら子の領域の左上へ寄せ、兄弟を押す（placeChild）。親は子が入る大きさに育ち、ページの形を押す。
// 自分か自分の子孫の中へ・子を持てない形の中へ・今と同じ親へは断る。紙に収まらなければ断る
export const ITEM_REPARENT = kit.defineAction({
  id: "item-reparent",
  attach: ON_PAPER,
  aiDescription:
    "Move a shape into a shape that can hold children (nests in its capabilities; parent: its id) or out to the page (parent: null). On drawings, give parent and edgeAttachment {side: top/right/bottom/left, ratio: 0..1 from left or top} without at to attach a non-container. Attachments cannot overlap each other. Omit edgeAttachment to detach. A normal move keeps its position (or putting its top-left at at, in paper pixels). Its children and the lines joined to them come along. Inside, it goes in the parent's child area (moved there if it is left of or above it), and the parent grows to hold it. Coming within 8 pixels of another shape would move it: " +
    CROWD_AI +
    " Pushed shapes move as in @matomezu/paper:item-place. It is refused into itself or its children, into a shape that cannot hold children, into its current parent unless attaching or detaching, or when it does not fit on the paper.",
  title: "Reparent item",
  target: "page",
  args: z.strictObject({
    item: z.string().min(1),
    edgeAttachment: z
      .strictObject({ side: z.enum(["top", "right", "bottom", "left"]), ratio: z.number().min(0).max(1) })
      .optional(),
    parent: z.string().min(1).nullable(), // 入れる先の形の id（null はページ）
    at: PointSchema.optional(), // 移したあとの左上（紙の上。無ければ今の所）
    crowd: CrowdSchema,
  }),
  permissionScope: { item: "item" },
  run: (page, args, ctx) => {
    const parent: ShapeParent = args.parent ?? PAGE_ITSELF // 引数の null は、ページそのもの
    const found = findShape(page, args.item)
    if (found === NO_ITEM || (found.parent === parent && !args.edgeAttachment && !found.shape.edgeAttachment))
      return {
        declined:
          found === NO_ITEM
            ? `there is no item ${args.item} on the page`
            : `${args.item} is in ${parent === PAGE_ITSELF ? "the page" : parent} already`,
      }
    // 抜いたページ（線の整えはまだかけない。抜いた形につながる線を残すため）
    const out = replaceShape(page, args.item, () => NO_ITEM)
    if (out === NO_ITEM) return { declined: `there is no item ${args.item} on the page` }
    const { edgeAttachment: _previous, ...shape } = found.shape
    // 入れる先は抜いたあとのページで探す（自分か自分の子孫の中へは、見つからないので断る）
    const into = parent === PAGE_ITSELF ? null : findShape(out, parent)
    if (into === NO_ITEM)
      return declined(
        args.parent !== null && subtreeOf(page, args.item).has(args.parent)
          ? `${args.parent} is ${args.item} itself or inside it`
          : `there is no shape ${args.parent} on the page`,
      )
    if (into && !nests(ctx.catalog, into.shape.item)) return declined(`${into.shape.id} takes no children`)
    if (args.edgeAttachment) {
      if (
        !into ||
        args.at ||
        nests(ctx.catalog, shape.item) ||
        !ctx.catalog.pageTypes.get(page.type)?.items.edgeAttachment
      )
        return declined("attach a non-container to a parent edge without at")
      const attached = replaceShape(
        out,
        into.shape.id,
        p =>
          ({ ...p, shapes: [...(p.shapes ?? []), { ...shape, edgeAttachment: args.edgeAttachment }] }) as PlacedShape,
      )
      if (attached === NO_ITEM) return declined("missing parent")
      const next = tidyPage(ctx.catalog, attached)
      if (!edgesFit(ctx.catalog, next))
        return declined("edge attachments must fit on paper without overlapping one another")
      return { next, result: {} }
    }
    const origin = into?.at ?? { x: 0, y: 0 }
    const free = subtreeOf(page, args.item)
    const grows = new Set([
      ...ancestorsOf(page, args.item),
      ...(into ? [into.shape.id, ...ancestorsOf(out, into.shape.id)] : []),
    ])
    // 紙の上の where へ移したページと、動いたほかの形
    const tryAt = (where: Point) => {
      const next = into
        ? placeChild(ctx.catalog, out, into.shape.id, shape, { x: where.x - origin.x, y: where.y - origin.y })
        : placeItem(ctx.catalog, out, { ...shape, ...where })
      return next !== CANNOT_PLACE ? { next, moved: movedShapes(ctx.catalog, page, next, free, grows) } : null
    }
    const tried = tryAt(args.at ?? found.at)
    if (!tried)
      return {
        declined: into
          ? `it does not fit on the paper there, inside ${into.shape.id}`
          : "it does not fit on the paper there",
      }
    if (args.crowd === "push" || tried.moved.length === 0) return { next: tried.next, result: {} }
    // 添える空き（入れる先の中の、ほかの形を動かさない所。紙の上の位置）
    const size = placedSize(ctx.catalog, shape)
    const calm = (at: Point) => tryAt({ x: at.x + origin.x, y: at.y + origin.y })?.moved.length === 0
    const spot = size !== NO_SIZE && freeAt(ctx.catalog, out, parent, size, calm)
    return crowded(ctx.catalog, page, tried.moved, spot ? { x: spot.x + origin.x, y: spot.y + origin.y } : null)
  },
})

// アイテムの項目を変える。props に書いた項目だけを変え、書かなかった項目はそのまま。null を書いた項目は消す（既定に戻す）。
// 形に当てるテーマ（theme）はページのタイプが使えるものだけ（渡したときだけ確かめる。残っている使えないテーマは、ほかの項目を変えても断らない）。形のキャプションが変わったら、20 字まで見える幅まで右へ広げ（base/place/size.ts の widenForCaption。狭めはしない）、
// 近づきすぎた相手を押す。押した相手が紙に収まらなければ、広げずに変える。項目の形に合わなければ断る
export const ITEM_UPDATE = kit.defineAction({
  id: "item-update",
  attach: ON_PAPER,
  aiDescription:
    "Change some props of a shape (also a child inside a parent; a connector is changed with its own actions). Props not given stay; a prop given as null is removed (back to its default). The shape's size does not change, except that a shape whose caption grows widens to show it (as far as the shape lets its caption widen it), pushing the shapes it would come too close to (when they would leave the paper, it stays as wide). When a shape's texts grow so its children's area moves down, its children move down with it, keeping how they lie.",
  title: "Update item",
  target: "page",
  args: z.strictObject({
    item: z.string().min(1),
    props: z.record(z.string(), z.unknown()),
  }),
  // props の中の id の入る所は、引数からはアイテムが決まらないので、どの形のアイテムの項目の形でも辿る
  argsShapeFor: (_, catalog) => shapePropsArgsShape(catalog),
  permissionScope: { item: "item" },
  run: (page, args, ctx) => {
    const found = findShape(page, args.item)
    if (found === NO_ITEM) return { declined: `there is no item ${args.item} on the page` }
    const now = found.shape
    const props = Object.fromEntries(Object.entries({ ...now.props, ...args.props }).filter(([, v]) => v !== null))
    const parsed = parsePlaced(ctx.catalog, { ...now, props })
    // テーマは、渡した props に書いたときだけ確かめる（使えないテーマが残っていても、ほかの項目は直せる）
    const given = {
      item: now.item,
      props: Object.fromEntries(Object.entries(args.props).filter(([, v]) => v !== null)),
    }
    if (!parsed || !shapeThemeFits(ctx.catalog, page.type, given))
      return {
        declined: !parsed
          ? `the props would not fit ${now.item} (see actions for the item)`
          : `the theme in props is not one page type ${page.type} can use`,
      }
    const item = settledShape(ctx.catalog, parsed, now)
    const wide = widenForCaption(ctx.catalog, page, now, item)
    // 広げて置けなければ、広げずに置く
    const widened = replaceAnywhere(ctx.catalog, page, wide, false)
    const next = widened === CANNOT_PLACE && wide !== item ? replaceAnywhere(ctx.catalog, page, item, false) : widened
    return next !== CANNOT_PLACE
      ? { next, result: {} }
      : { declined: `${args.item} would not fit on the paper with these props: the items it would push cannot move` }
  },
})

// アイテムの大きさを変える（大きさを変えられるアイテムだけ）。渡した値だけを変える。x・y を渡せば左上も動かす（左や上の辺をつかんで変えるとき）。
// 近づきすぎた相手は、育った向きに押してどけ、押した列が紙からはみ出すなら、押された形を縮めて収める（base/place/items.ts の replacePushing）。
// 大きさを項目に写す形（定義の resizedTo）は、w・h を書かずに写した項目にし、求めた幅にならなければ（項目の取れる範囲の外）断る。
// 一番小さい大きさより小さい・紙からはみ出す（前から紙の外にあった形は、はみ出しの量が増える）・縮めても収まらないなら断る
export const ITEM_RESIZE = kit.defineAction({
  id: "item-resize",
  attach: ON_PAPER,
  aiDescription:
    "Change the size of an item that can be resized (resizable in its capabilities): only w and h given change; x and y move its top-left too. An item whose height comes from its contents changes only its width: its height follows the width, and h and y are ignored. For a picture with its caption under it, w is the widest its caption may be (it wraps only past it): the item narrows to its caption and picture; figureW and figureH change the size of its picture (width and height apart), which stays in the middle: the item keeps its middle and its top (x and y move it). An item that keeps its proportions (such as a scrap, whose size is its area × scale) changes by w alone: h is ignored, its height follows, and a w its own limits cannot give is refused. An edge attachment keeps its point on the edge through resizing. Any other child stays in its parent's child area (x and y are from the parent's top-left) and pushes the other children, which do not shrink; its parent grows to hold it and pushes the page's shapes. Shapes it would come within 8 pixels of are pushed the way it grew; when they reach the paper's edge, the pushed shapes shrink (no narrower than their caption or first line, no lower than one line). It is refused below the item's smallest size, off the paper (for a shape already off it, further off than it was), or when they cannot shrink enough.",
  title: "Resize item",
  target: "page",
  args: z.strictObject({
    item: z.string().min(1),
    w: z.number().optional(),
    h: z.number().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    figureW: z.number().optional(),
    figureH: z.number().optional(),
  }),
  permissionScope: { item: "item" },
  // 文字の切れた形を、全部を出すのに要る大きさにする（base の、AI に見せる切れ）。高さが幅で決まる形は、幅だけを変える
  truncatedFix: (catalog, item, { w, h }) => {
    if (!catalog.items.get(item.item)?.capabilities.includes("resizable")) return NO_TRUNCATED_FIX
    const stretch = stretchOf(catalog, item.item, "items")
    const tall = stretch === "width" || stretch === "ratio" ? undefined : h
    if (w === undefined && tall === undefined) return NO_TRUNCATED_FIX
    return { item: item.id, ...(w !== undefined ? { w } : {}), ...(tall !== undefined ? { h: tall } : {}) }
  },
  run: (page, args, ctx) => {
    const found = findShape(page, args.item)
    if (found === NO_ITEM) return { declined: `there is no item ${args.item} on the page` }
    const now = found.shape
    if (!ctx.catalog.items.get(now.item)?.capabilities.includes("resizable"))
      return { declined: `${now.item} cannot be resized` }
    const size = placedSize(ctx.catalog, now)
    if (size === NO_SIZE) return { declined: `${args.item} has no size to change` }
    const stretch = stretchOf(ctx.catalog, now.item, "items")
    const widthOnly = stretch === "width"
    // ピクトを持つ形は、先にピクトの大きさを変える（枠の真ん中と上を保つ）
    const figured = figureArgs(ctx.catalog, now, args)
    if (isDeclined(figured)) return figured
    const moved = {
      ...figured,
      x: args.x ?? figured.x,
      y: widthOnly && figured === now ? now.y : (args.y ?? figured.y),
    }
    const wanted = { w: args.w ?? size.w, h: widthOnly || stretch === "ratio" ? size.h : (args.h ?? size.h) }
    const resized = placedOrDeclined(ctx.catalog, sizedTo(ctx.catalog, moved, wanted))
    const def = shapeDefOf(ctx.catalog, now.item)
    // 大きさを項目に写す形は、項目が受けない大きさを名指す
    if (isDeclined(resized))
      return def !== NO_SHAPE_DEF && def.resizedTo
        ? declined(`${now.item} cannot take the size ${wanted.w}x${wanted.h}: ${resized.declined}`)
        : resized
    // 項目に写した形は、求めた幅になったか（切り上げの 1px は許す）
    const got = def !== NO_SHAPE_DEF && def.resizedTo ? placedSize(ctx.catalog, resized) : NO_SIZE
    if (got !== NO_SIZE && Math.abs(got.w - wanted.w) > 1)
      return { declined: `${now.item} cannot be ${wanted.w} wide: its props do not reach that width` }
    // 幅だけの形は、新しい幅で決まる高さにする
    const fitted = widthOnly ? placedSize(ctx.catalog, resized) : NO_SIZE
    const item = fitted !== NO_SIZE ? { ...resized, h: fitted.h } : resized
    const next = replaceAnywhere(ctx.catalog, page, item, true)
    return next !== CANNOT_PLACE
      ? { next, result: {} }
      : { declined: "it does not fit on the paper at that size, even shrinking the items it pushes" }
  },
})

// 大きさを変えるアクションの、ピクトの大きさ（figureW・figureH）を変えた形（渡していなければ now のまま）。ピクトの大きさを変えられない形なら断る
function figureArgs(
  catalog: CoreCatalog,
  now: PlacedShape,
  args: { item: string; figureW?: number | undefined; figureH?: number | undefined },
): PlacedShape | Declined {
  if (args.figureW === undefined && args.figureH === undefined) return now
  const figure = shapeFigureOf(catalog, now)
  if (figure === NO_FIGURE || !figureResizable(catalog, now))
    return declined(`${now.item} has no picture whose size can change: give w and h`)
  const fig = figure.rect
  const next = figureResized(catalog, now, { w: args.figureW ?? fig.w, h: args.figureH ?? fig.h })
  return next === CANNOT_RESIZE ? declined(`${now.item} has no picture whose size can change: give w and h`) : next
}

// アイテムを消す（どの深さの子の形も。形は子孫ごと消える）。無いアイテムを含むなら断る
export const ITEM_REMOVE = kit.defineAction({
  id: "item-remove",
  attach: ON_PAPER,
  aiDescription:
    "Remove items (shapes, connectors, and children inside a parent) from a page. Removing a shape removes its children and the connectors joined to any of them.",
  title: "Remove items",
  target: "page",
  args: z.strictObject({ items: z.array(z.string().min(1)).min(1) }),
  permissionScope: { items: "items" },
  run: (page, args, ctx) => {
    const next = removeItems(ctx.catalog, page, args.items)
    return next !== CANNOT_PLACE
      ? { next, result: {} }
      : { declined: `not all of ${args.items.join(", ")} are items on the page` }
  },
})
