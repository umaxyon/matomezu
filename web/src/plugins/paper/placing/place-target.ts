// 置く道具の置き先: ポインタの所に置く物の形と、入れる親・左上・置けるか（item-place と同じ決まり）
import {
  type CoreCatalog,
  type Declined,
  findShape,
  type ItemPage,
  NO_ITEM,
  NO_PROPS,
  PAGE_ITSELF,
  type PlacedShape,
  type Point,
  type ShapeParent,
  type Size,
  shapeSchema,
  walkShapes,
} from "../../../plugin-api"
import {
  CANNOT_PLACE,
  childOrigin,
  declined,
  frameOf,
  freeSpotIn,
  NO_FRAME,
  NO_SHAPE_DEF,
  NO_SIZE,
  NO_SPOT,
  placeChild,
  placedSize,
  placeItem,
  shapeDefOf,
} from "../../base"
import { crowded, NO_FREE_SPOT } from "./crowd"
import { innermostAt, nests } from "./reparent"

// 大きさ size の形を、親 parent（PAGE_ITSELF はページ）の中に置ける空きの左上（item-place の at と同じく、親があれば親の左上から）。
// 空きは base の freeSpotIn の格子で、fits が通す目（Frame の左上からでなく、この at で受ける）。無ければ null
export function freeAt(
  catalog: CoreCatalog,
  page: ItemPage,
  parent: ShapeParent,
  size: Size,
  fits: (at: Point) => boolean = () => true,
): Point | null {
  const frame = frameOf(catalog, page, parent)
  if (frame === NO_FRAME) return null
  const at = (spot: Point) => ({ x: spot.x + frame.origin.x, y: spot.y + frame.origin.y })
  const spot = freeSpotIn(frame, size, s => fits(at(s)))
  return spot === NO_SPOT ? null : at(spot)
}

// 値 value が断りか（置いた形のデータには項目の名前を自由に持つ物があり、"declined" in では形の側が絞れないため）
export const isDeclined = <T extends object>(value: T | Declined): value is Declined =>
  "declined" in value && typeof (value as { declined?: unknown }).declined === "string"

// 置いた形のデータとして確かめた形（形の定義の項目と中身の形。表に無い形は通らない）。通らなければ、形でないアイテムか、合わないフィールドを名指す断り
export function placedOrDeclined(
  catalog: CoreCatalog,
  value: { item: string; [field: string]: unknown },
): PlacedShape | Declined {
  const def = shapeDefOf(catalog, value.item)
  if (def === NO_SHAPE_DEF)
    return declined(
      catalog.items.has(value.item) ? `${value.item} is not a shape` : `there is no item type ${value.item}`,
    )
  const parsed = shapeSchema(def, undefined, false, true).safeParse(value)
  if (parsed.success) return parsed.data as PlacedShape
  const issue = parsed.error.issues[0]
  const field = issue?.path[0]
  // 幅と高さは、一番小さい大きさを添える
  const min = field === "w" ? def.min?.w : field === "h" ? def.min?.h : undefined
  if ((field === "w" || field === "h") && min !== undefined && typeof value[field] === "number" && value[field] < min)
    return declined(
      `${field} ${value[field]} is under the smallest ${field === "w" ? "width" : "height"} of ${value.item}, ${min}`,
    )
  const where = issue && issue.path.length > 0 ? issue.path.map(String).join(".") : "the data"
  return declined(`${where} does not fit ${value.item}: ${issue?.message ?? "not its shape"}`)
}

// 入れる先に子を入れられる
export const HOLDS_CHILDREN = "holds"

// 形 parent（PAGE_ITSELF はページ）に子を入れられれば HOLDS_CHILDREN。入れられなければ、無い形か子を持てない形かを名指す断り
export function holdsChildren(
  catalog: CoreCatalog,
  page: ItemPage,
  parent: ShapeParent,
): typeof HOLDS_CHILDREN | Declined {
  if (parent === PAGE_ITSELF) return HOLDS_CHILDREN
  const found = findShape(page, parent)
  if (found === NO_ITEM) return declined(`there is no shape ${parent} on the page`)
  return nests(catalog, found.shape.item) ? HOLDS_CHILDREN : declined(`${parent} takes no children`)
}

// 置いた形のデータとして確かめた形（placedOrDeclined が通さなければ null）
export function parsePlaced(
  catalog: CoreCatalog,
  value: { item: string; [field: string]: unknown },
): PlacedShape | null {
  const shape = placedOrDeclined(catalog, value)
  return isDeclined(shape) ? null : shape
}

// 置こうとしている物 item を、項目を既定（渡す値 given が NO_PROPS でなければその値。NO_PROPS で、定義が placingProps を書いていればその値）にして置いた形（置けるかを試すための形。ページには書かないので、id は置いた物と重なってもよい）。置けない物なら null
export function placingShape(
  catalog: CoreCatalog,
  item: string,
  given: object | typeof NO_PROPS = NO_PROPS,
): PlacedShape | null {
  const def = shapeDefOf(catalog, item)
  if (def === NO_SHAPE_DEF) return null
  const props = def.props.safeParse(given === NO_PROPS ? (def.placingProps ?? {}) : given)
  return props.success ? parsePlaced(catalog, { id: "placing", item, x: 0, y: 0, props: props.data }) : null
}

// 置く道具の置き先: 入れる親 parent（null はページ）と、左上 at（item-place と同じく、親があれば親の左上から）。
// free なら空きに置く（at は、置く物の定義の大きさで探した空き。置くときは at を渡さず、中身を決めた大きさで item-place が探し直す）。
// shown は、置く所の紙の上の左上（点線の影を描く所）。fits は、そこに置けるか（ページに置くなら紙からはみ出さないか。親の中と空きは置ける）
export interface PlaceTarget {
  parent: ShapeParent
  at: Point
  free: boolean
  shown: Point
  fits: boolean
}

// 置く道具で、ポインタの点 pointer（紙の上）の所に、左上 at（紙の上）で形 shape（placingShape）を置くときの置き先。
// 点の下の一番内側の形が子を持てる形なら、その中の at（子の領域より左や上なら、item-place と同じく子の領域の左上へ寄せた所に影を描く）。
// 子を持てない形（リスト・シェイプなど）なら、その形の親（ページか形）の中の空き（freeAt）。点の下に形が無ければ、ページの at。空きが無ければ null。
// 置けるか（fits）は、画面と同じに押して置いてみて決める（親が育って紙からはみ出すなら置けない）
export function placeTarget(
  catalog: CoreCatalog,
  page: ItemPage,
  pointer: Point,
  at: Point,
  shape: PlacedShape,
): PlaceTarget | null {
  const size = placedSize(catalog, shape)
  if (size === NO_SIZE) return null
  const under = innermostAt(catalog, page, pointer)
  if (!under) {
    const fits = placeItem(catalog, page, { ...shape, ...at }) !== CANNOT_PLACE
    return { parent: PAGE_ITSELF, at, free: false, shown: at, fits }
  }
  if (nests(catalog, under.shape.item)) {
    const inner = { x: at.x - under.at.x, y: at.y - under.at.y }
    const origin = childOrigin(catalog, under.shape)
    const shown = { x: under.at.x + Math.max(inner.x, origin.x), y: under.at.y + Math.max(inner.y, origin.y) }
    const fits = placeChild(catalog, page, under.shape.id, shape, inner) !== CANNOT_PLACE
    return { parent: under.shape.id, at: inner, free: false, shown, fits }
  }
  const spot = freeAt(catalog, page, under.parent, size)
  const base =
    under.parent === PAGE_ITSELF ? { x: 0, y: 0 } : walkShapes(page).find(s => s.shape.id === under.parent)?.at
  if (!spot || !base) return null
  return { parent: under.parent, at: spot, free: true, shown: { x: base.x + spot.x, y: base.y + spot.y }, fits: true }
}

// 置く・貼る所 at（無ければ最初の空き）で tryAt を試した結果に、その at を足して返す。push でなければ、ほかの形を動かす所には置かない。
// 空きが無い・収まらない・ほかの形を動かすときは断る。what は断りの文の頭（"it does" か "they do"）
export function triedAt<T extends { moved: readonly string[] }>(
  catalog: CoreCatalog,
  page: ItemPage,
  o: {
    parent: ShapeParent
    size: Size
    at: Point | undefined
    push: boolean
    what: "it does" | "they do"
    tryAt: (at: Point) => T | null // そこに置いた結果と、動いたほかの形。置けなければ null
  },
): (T & { at: Point }) | Declined {
  const { parent, size, push, tryAt } = o
  const calm = (at: Point) => {
    const tried = tryAt(at)
    return tried !== null && (push || tried.moved.length === 0)
  }
  const at = o.at ?? freeAt(catalog, page, parent, size, calm)
  if (!at)
    return {
      declined: `there is no free spot for it${push ? "" : ' (crowd "push" pushes the others)'}`,
      kind: NO_FREE_SPOT,
    }
  const tried = tryAt(at)
  if (!tried)
    return {
      declined: `${o.what} not fit on the paper there${parent === PAGE_ITSELF ? "" : `, inside ${parent}`}`,
    }
  if (!push && tried.moved.length > 0)
    return crowded(catalog, page, tried.moved, freeAt(catalog, page, parent, size, calm))
  return { ...tried, at }
}
