// 置く道具の置き先: ポインタの所に置く物の形と、入れる親・左上・置けるか（item-place と同じ決まり）
import {
  type CoreCatalog,
  type ItemPage,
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

// 置いた形のデータとして確かめる（形の定義の項目と中身の形。表に無い形は通らない）
export function parsePlaced(
  catalog: CoreCatalog,
  value: { item: string; [field: string]: unknown },
): PlacedShape | null {
  const def = shapeDefOf(catalog, value.item)
  const parsed = def !== NO_SHAPE_DEF ? shapeSchema(def).safeParse(value) : undefined
  return parsed?.success ? (parsed.data as PlacedShape) : null
}

// 置こうとしている物 item を、項目を既定（渡す値 given が NO_PROPS でなければその値）にして置いた形（置けるかを試すための形。ページには書かないので、id は置いた物と重なってもよい）。置けない物なら null
export function placingShape(
  catalog: CoreCatalog,
  item: string,
  given: object | typeof NO_PROPS = NO_PROPS,
): PlacedShape | null {
  const props = catalog.items.get(item)?.props.safeParse(given === NO_PROPS ? {} : given)
  return props?.success ? parsePlaced(catalog, { id: "placing", item, x: 0, y: 0, props: props.data }) : null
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
