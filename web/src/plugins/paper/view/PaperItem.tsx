// 紙のビューに置いたアイテム 1 つ: 結んだビューで描き（ビューの無いアイテムは枠だけ）、ドラッグ中の見た目・子の形・つなぐもののビューが重ねる物・大きさを変えるつかむ所を添える。
// ポインタの操作は、押した所の一番内側の形だけが受ける。
// 形ごとに描き直す: 紙のビューが形ごとに決めた値（ItemState）と、つなぐもののビューの求め（ShapeMarks）のうち自分の形の分が変わったときだけ描き直す。
// 受け口と重ねる物は、紙のビューが同じ物のまま渡す（ItemHandlers）
import {
  type ComponentType,
  type CSSProperties,
  createContext,
  type MouseEvent,
  memo,
  type PointerEvent,
  type ReactNode,
  useContext,
} from "react"
import type { CoreCatalog, PlacedShape, Point } from "../../../plugin-api"
import {
  type ItemViewProps,
  TokenScope,
  useCoreCatalog,
  useShapeMarks,
  useTokenScope,
  useUiCatalog,
} from "../../../plugin-api/ui"
import {
  type Edges,
  figureResizable,
  NO_FIGURE,
  NO_SHAPE_DEF,
  NO_SIZE,
  placedSize,
  shapeDefOf,
  shapeFigureOf,
  stretchOf,
} from "../../base"
import { type SearchLit, useAnchorRef } from "../../base/ui"
import { dragLook } from "../placing/shown"
import styles from "./PaperView.module.css"

// 祖先の形が、ドラッグ中の見た目（薄く・透かし）を持っているか（子の形は、祖先に掛かった濃さをもう一度掛けない）
const LookAbove = createContext(false)

// 形のビューに渡す中身: 形の定義の content に宣言したフィールドの名前 → その値
function contentOf(catalog: CoreCatalog, item: PlacedShape): Readonly<Record<string, unknown>> {
  const def = shapeDefOf(catalog, item.item)
  const fields = Object.keys((def !== NO_SHAPE_DEF && def.content) || {})
  return Object.fromEntries(fields.map(k => [k, (item as Record<string, unknown>)[k]]))
}

// 形 1 つを描く値（紙のビューが形ごとに決める。子の形の分も）。描き直すかは、この値を値で比べて決める
export interface ItemState {
  item: PlacedShape // 描く形（下書き・大きさを変えている途中を重ねたもの）
  shift: Point | null // ドラッグ中にずらして描く量（紙の上）
  selected: boolean
  found: SearchLit // 検索の当たりの光り方
  dropTarget: boolean // ドラッグで離すと入る先か、置こうとしている間に押すと入る先か
  holdsDropTarget: boolean // 離すと入る先か、その祖先か（薄くしない）
  holdsDragged: boolean // ドラッグで動かしている形の祖先か（薄くせず、手前に出す。動かしている形が兄弟の形の下にもぐらないよう）
  stretchable: boolean // 四辺と四隅をつかんで大きさを変えられるか
  children: readonly ItemState[] // 子の形（形の中に描く）
}

// 紙のビューが形に渡す受け口（形の id を引数で受ける）と、形の上に重ねるつなぐもののビューの物。紙のビューは同じ物のまま渡す
export type ItemHandlers = {
  hover(id: string, on: boolean): void
  pointerDown(e: PointerEvent<HTMLDivElement>, id: string): void
  pointerMove(e: PointerEvent<HTMLDivElement>): void
  pointerUp(e: PointerEvent<HTMLDivElement>): void
  pointerCancel(e: PointerEvent<HTMLDivElement>): void
  doubleClick(id: string): void
  contextMenu(e: MouseEvent<HTMLDivElement>, id: string): void
  stretchDown(e: PointerEvent<HTMLDivElement>, id: string, edges: Edges): void
  stretchMove(e: PointerEvent<HTMLDivElement>): void
  stretchUp(e: PointerEvent<HTMLDivElement>): void
  stretchCancel(e: PointerEvent<HTMLDivElement>): void
}
export interface ItemOverlay {
  id: string // つなぐものの定義の id
  Overlay: ComponentType<{ id: string }>
}
export const ItemHandlersContext = createContext<ItemHandlers | null>(null)
export const ItemOverlaysContext = createContext<readonly ItemOverlay[]>([])

interface ItemProps {
  state: ItemState
  zoom: number // ステージの今の倍率（形のビューに渡す）
  dragged: readonly string[] // ドラッグで動かしているアイテム（動かしていなければ同じ空の並び）
  resizing: string | null // 大きさを変えているアイテム
}

const sameShift = (a: Point | null, b: Point | null) => a === b || (!!a && !!b && a.x === b.x && a.y === b.y)
// 形を描く値が同じか（子の形の分も）
function sameItemState(a: ItemState, b: ItemState): boolean {
  return (
    a === b ||
    (a.item === b.item &&
      sameShift(a.shift, b.shift) &&
      a.selected === b.selected &&
      a.found === b.found &&
      a.dropTarget === b.dropTarget &&
      a.holdsDropTarget === b.holdsDropTarget &&
      a.holdsDragged === b.holdsDragged &&
      a.stretchable === b.stretchable &&
      a.children.length === b.children.length &&
      a.children.every((c, i) => sameItemState(c, b.children[i] as ItemState)))
  )
}
const sameItemProps = (a: ItemProps, b: ItemProps) =>
  a.zoom === b.zoom && a.dragged === b.dragged && a.resizing === b.resizing && sameItemState(a.state, b.state)

// ポインタの操作を受けるのは、押した所の一番内側の形だけ（子の形の上の操作は、親の形に渡さない）
const innermost = (e: { target: EventTarget; currentTarget: Element }) =>
  (e.target as Element).closest("[data-item]") === e.currentTarget

// 大きさを変えるためにつかめる所: 四辺と四隅（角は 2 つの辺を動かす。幅だけを変えられる形は左右の辺だけ）
const GRIPS: readonly { at: string; edges: Edges }[] = [
  { at: "left", edges: { x: "left" } },
  { at: "right", edges: { x: "right" } },
  { at: "top", edges: { y: "top" } },
  { at: "bottom", edges: { y: "bottom" } },
  { at: "top-left", edges: { x: "left", y: "top" } },
  { at: "top-right", edges: { x: "right", y: "top" } },
  { at: "bottom-left", edges: { x: "left", y: "bottom" } },
  { at: "bottom-right", edges: { x: "right", y: "bottom" } },
]

// 絵と字を分けて持つ形（base の figureOf と resizedFigure）の、絵の四隅のつかめる所（形の左上からの位置）。ほかの形は無い
function figureGrips(catalog: CoreCatalog, item: PlacedShape): { at: string; edges: Edges; style: CSSProperties }[] {
  const figure = shapeFigureOf(catalog, item)
  if (figure === NO_FIGURE || !figureResizable(catalog, item)) return []
  const r = figure.rect
  return GRIPS.filter(g => g.edges.x && g.edges.y).map(g => ({
    at: g.at,
    edges: { ...g.edges, figure: true },
    style: {
      left: `calc(${g.edges.x === "left" ? r.x : r.x + r.w}px - 6px)`,
      top: `calc(${g.edges.y === "top" ? r.y : r.y + r.h}px - 6px)`,
      right: "auto",
      bottom: "auto",
    },
  }))
}

// 絵と字を分けて持つ形の、絵の周りの線の位置（形の左上から）
function figureFrameStyle(catalog: CoreCatalog, item: PlacedShape): CSSProperties {
  const figure = shapeFigureOf(catalog, item)
  if (figure === NO_FIGURE) return {}
  const r = figure.rect
  return { left: r.x, top: r.y, width: r.w, height: r.h }
}

// 置いたアイテム 1 つ。つなぐもののビューの求めと、祖先の見た目から、自分の形の見た目だけを決めて渡す（求めが変わっても、自分の形の分が同じなら本体は描き直さない）
export const Item = memo(function Item({ state, zoom, dragged, resizing }: ItemProps) {
  const marks = useShapeMarks()
  const above = useContext(LookAbove)
  const id = state.item.id
  const look = dragLook(id, {
    keep: marks.keep,
    dragged,
    resizing,
    above,
    holds: state.holdsDropTarget || state.holdsDragged,
  })
  return (
    <ItemBody
      state={state}
      zoom={zoom}
      dragged={dragged}
      resizing={resizing}
      look={look}
      target={marks.target === id}
      lookAbove={above}
    />
  )
}, sameItemProps)

interface BodyProps extends ItemProps {
  look: ReturnType<typeof dragLook>
  target: boolean // つなぐもののビューが相手として強調する形か
  lookAbove: boolean
}

// 置いたアイテム 1 つの本体。結んだビューで描き、ビューの無いアイテムは枠だけを描く
const ItemBody = memo(
  function ItemBody({ state, zoom, dragged, resizing, look, target, lookAbove }: BodyProps) {
    const catalog = useCoreCatalog()
    const handlers = useContext(ItemHandlersContext)
    const overlays = useContext(ItemOverlaysContext)
    const anchor = useAnchorRef() // アイテムにアンカーを付ける（そばにスタンドを立てられる）
    const { item, shift } = state
    const id = item.id
    const size = placedSize(catalog, item)
    const tokens = useTokenScope(item.item) // そのアイテムのプラグインのテーマキー（--<名前>）
    // 幅だけを変えられる形（base の stretch）は左右の辺だけ、比を保つ形は角だけをつかめる
    const stretch = stretchOf(catalog, item.item)
    // 絵と字を分けて持つ形は、絵の四隅で絵の大きさを、枠の左右で字の入る最大の幅を変える
    const figure = figureGrips(catalog, item)
    const grips =
      stretch === "width" || figure.length > 0
        ? GRIPS.filter(g => !g.edges.y)
        : stretch === "ratio"
          ? GRIPS.filter(g => g.edges.x && g.edges.y)
          : GRIPS
    const own =
      <E extends PointerEvent<HTMLDivElement> | MouseEvent<HTMLDivElement>>(f: (e: E) => void) =>
      (e: E) => {
        if (innermost(e)) f(e)
      }
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: 形を選ぶ・動かすのはポインタの操作で、キーの操作はメニューとコマンドが受ける
      <div
        ref={anchor(id)}
        data-item={id}
        data-shape
        data-target={target}
        className={styles.item}
        onPointerEnter={() => handlers?.hover(id, true)}
        onPointerLeave={() => handlers?.hover(id, false)}
        data-selected={state.selected}
        data-search={state.found}
        data-drop-target={state.dropTarget}
        data-look={look}
        data-holds-dragged={state.holdsDragged}
        style={{
          left: item.x,
          top: item.y,
          width: size !== NO_SIZE ? size.w : undefined,
          height: size !== NO_SIZE ? size.h : undefined,
          transform: shift ? `translate(${shift.x}px, ${shift.y}px)` : undefined,
          ...tokens,
        }}
        onPointerDown={own(e => handlers?.pointerDown(e, id))}
        onPointerMove={own(e => handlers?.pointerMove(e))}
        onPointerUp={own(e => handlers?.pointerUp(e))}
        onPointerCancel={own(e => handlers?.pointerCancel(e))}
        onDoubleClick={own(() => handlers?.doubleClick(id))}
        onContextMenu={own(e => handlers?.contextMenu(e, id))}
      >
        <ShapeView item={item} zoom={zoom} />
        <LookAbove.Provider value={lookAbove || look !== undefined}>
          {state.children.map(c => (
            <Item key={c.item.id} state={c} zoom={zoom} dragged={dragged} resizing={resizing} />
          ))}
        </LookAbove.Provider>
        {overlays.map(({ id: def, Overlay }) => (
          <TokenScope key={def} def={def}>
            <Overlay id={id} />
          </TokenScope>
        ))}
        {state.stretchable && figure.length > 0 && (
          <div className={styles.figureFrame} style={figureFrameStyle(catalog, item)} aria-hidden="true" />
        )}
        {state.stretchable &&
          figure.map(g => (
            <div
              key={`figure-${g.at}`}
              className={styles.grip}
              data-grip={g.at}
              data-figure
              style={g.style}
              onPointerDown={e => handlers?.stretchDown(e, id, g.edges)}
              onPointerMove={e => handlers?.stretchMove(e)}
              onPointerUp={e => handlers?.stretchUp(e)}
              onPointerCancel={e => handlers?.stretchCancel(e)}
            />
          ))}
        {state.stretchable &&
          grips.map(g => (
            <div
              key={g.at}
              className={styles.grip}
              data-grip={g.at}
              data-shown={figure.length > 0 || undefined}
              onPointerDown={e => handlers?.stretchDown(e, id, g.edges)}
              onPointerMove={e => handlers?.stretchMove(e)}
              onPointerUp={e => handlers?.stretchUp(e)}
              onPointerCancel={e => handlers?.stretchCancel(e)}
            />
          ))}
      </div>
    )
  },
  (a, b) => sameItemProps(a, b) && a.look === b.look && a.target === b.target && a.lookAbove === b.lookAbove,
)

// 形のビュー（形のプラグインのビュー）。形（同じ物なら同じ値）と倍率が変わらなければ描き直さない（ドラッグ中の見た目や選んだかが変わっても、形の枠だけを描き直す）
const ShapeView = memo(function ShapeView({ item, zoom }: { item: PlacedShape; zoom: number }) {
  const catalog = useCoreCatalog()
  const ui = useUiCatalog().items.get(item.item)
  const size = placedSize(catalog, item)
  const View = ui?.view as ((p: ItemViewProps<PlacedShape["props"]>) => ReactNode) | undefined
  return View && size !== NO_SIZE ? (
    <View
      props={item.props}
      size={size}
      id={item.id}
      content={contentOf(catalog, item)}
      zoom={zoom}
      hasChildren={(item.shapes?.length ?? 0) > 0}
    />
  ) : (
    <div className={styles.unknownItem} />
  )
})
