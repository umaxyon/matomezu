// 描画シェイプのレイヤーのポインタ（SlideLayer の SlidePageView が使う）: ポインタの所を紙の上の点に直す（useLayerPoints）のと、
// 押す・動かす・離すで、選ぶ・動かす・つまみで変える・回す・なぞって置く・ドラッグ枠で選ぶ（useSlidePointer）。
// ドラッグの途中の様子（動かした量・つまみで変えた枠・なぞった点・ドラッグ枠）はフックが持ち、離したときに 1 回だけコマンドを呼ぶ（元に戻すのも 1 回）。
// 置いたばかりの字を書くアイテム（文字枠・吹き出し）が選ばれたら、そのまま文字を書く
import { type PointerEvent, type RefObject, useEffect, useRef, useState } from "react"
import {
  type ItemId,
  type ItemPage,
  NO_PAGE,
  NO_PAPER,
  type PlacedShape,
  type Point,
  type Rect,
  type StageView,
} from "../../../../plugin-api"
import { isEditable, useActions, useCommand, useCoreCatalog, useToPaper } from "../../../../plugin-api/ui"
import { NO_FIGURE, PLACE_OFFSET, slideFigureOf } from "../../../base"
import { modPressed, usePlacesOnRelease } from "../../../base/ui"
import { initialScaleOf } from "../actions"
import { SLIDE_MOVE_TO, SLIDE_PUT, SLIDE_RESHAPE, SLIDE_SET } from "../commands"
import { KEEP_FRAME, lineRuleOf, movedHandleProps, NOT_LINE, squarable, writesText } from "../item-rules"
import {
  CLICK,
  type Drag,
  dragOnPress,
  drawnPlacement,
  figureDragged,
  type Live,
  movesBy,
  sweptSelection,
  textGripped,
} from "../layer"
import {
  isCorner,
  pointsOnPaper,
  rectOf,
  resizedRect,
  rotatedTo,
  roundRect,
  shapeProps,
  snappedTo45,
  spanOf,
  squaredEnd,
} from "../rect"
import { ADDED_EDIT } from "../scope"
import { GRIPS } from "./Selection"

// ポインタの所の点: レイヤー（表示領域）の左上からの点と、紙の上の点（測れなければ null）
export interface LayerPoints {
  localAt: (e: { clientX: number; clientY: number }) => Point | null
  paperAt: (e: { clientX: number; clientY: number }, back?: Point) => Point | null
}

// レイヤーの要素 ref と、slide の形をずらして描く量 offset から、ポインタの所の点を出す
export function useLayerPoints(ref: RefObject<HTMLDivElement | null>, offset: Point): LayerPoints {
  const toPaperAt = useToPaper()
  // ポインタの位置を、レイヤー（表示領域）の左上からの点に（測れなければ null）
  const localAt = (e: { clientX: number; clientY: number }): Point | null => {
    const r = ref.current?.getBoundingClientRect()
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : null
  }
  // ポインタの所（back は、そこから左上へ離す画面の px）の、紙の上の点
  const paperAt = (e: { clientX: number; clientY: number }, back: Point = { x: 0, y: 0 }): Point | null => {
    const el = ref.current
    if (!el) return null
    const r = el.getBoundingClientRect()
    const at = toPaperAt({ x: e.clientX - r.left - back.x, y: e.clientY - r.top - back.y })
    return at === NO_PAPER ? null : { x: at.x - offset.x, y: at.y - offset.y }
  }
  return { localAt, paperAt }
}

// 押す・動かす・離すの聞き手と、ドラッグの途中の様子（描くのはビュー）
interface SlidePointer {
  onPointerDown: (e: PointerEvent<HTMLDivElement>) => void
  onPointerMove: (e: PointerEvent<HTMLDivElement>) => void
  onPointerUp: (e: PointerEvent<HTMLDivElement>) => void
  onPointerCancel: () => void
  onPointerLeave: () => void
  live: Live | null
  drawn: Point[] | null // 置こうとしてなぞっている途中の点（紙の上）
  hover: Point | null // 押して置く形を置こうとしている間の、押すと置く左上（紙の上）
  shift: { ids: ReadonlySet<string>; by: Point } | null // 動かしている途中の、動かす物と動いた量
  dragFrame: Rect | null // ドラッグ枠の途中の四角（紙の上）
}

// SlidePageView が決めた物: 描くページと形、選んでいる物、置こうとしている形（placing。stamp はなぞらずに押した所に置く形か）とその項目
interface PointerOn {
  stage: StageView
  page: ItemPage | typeof NO_PAGE
  shapes: readonly PlacedShape[]
  chosen: readonly PlacedShape[]
  selected: PlacedShape | undefined
  placing: ItemId | null
  stamp: boolean
  placingProps: Readonly<Record<string, unknown>> | undefined
  paperAt: LayerPoints["paperAt"]
}

export function useSlidePointer({
  stage,
  page,
  shapes,
  chosen,
  selected,
  placing,
  stamp,
  placingProps,
  paperAt,
}: PointerOn): SlidePointer {
  const catalog = useCoreCatalog()
  const { select, setEditing } = useActions()
  const put = useCommand(SLIDE_PUT.id)
  const moveTo = useCommand(SLIDE_MOVE_TO.id)
  const reshape = useCommand(SLIDE_RESHAPE.id)
  const set = useCommand(SLIDE_SET.id)
  const drag = useRef<Drag | null>(null)
  const [live, setLive] = useState<Live | null>(null)
  const [drawn, setDrawn] = useState<Point[] | null>(null) // 置こうとしてなぞっている途中の点（紙の上）
  const [hover, setHover] = useState<Point | null>(null) // 押して置く形を置こうとしている間の、押すと置く左上（紙の上）
  const [shift, setShift] = useState<{ ids: ReadonlySet<string>; by: Point } | null>(null) // 動かしている途中の、動かす物と動いた量
  const [dragFrame, setDragFrame] = useState<Rect | null>(null) // ドラッグ枠の途中の四角（紙の上）
  const typeNext = useRef(false) // 置いた文字枠で、そのまま文字を打つ

  // 置いたばかりの字を書くアイテム（文字枠・吹き出し）が選ばれたら、そのまま文字を書く
  useEffect(() => {
    if (typeNext.current && selected && writesText(catalog, selected.item)) {
      typeNext.current = false
      setEditing(ADDED_EDIT)
    }
  }, [selected, setEditing, catalog])

  const finish = () => {
    drag.current = null
    setLive(null)
    setDrawn(null)
    setShift(null)
    setDragFrame(null)
  }
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || stage.pans) return
    const target = e.target as Element
    if (target.closest("[data-bar]") || isEditable(target)) return
    e.currentTarget.focus({ preventScroll: true }) // 消すキーは、このビューが焦点を持つ間に効く
    const at = paperAt(e)
    if (!at) return
    const gripEl = target.closest<HTMLElement>("[data-grip]")
    const gripId = gripEl?.dataset.grip
    const pointEl = target.closest<HTMLElement>("[data-point]")
    const pressed = dragOnPress(
      catalog,
      {
        pointer: e.pointerId,
        at,
        // 大きさが項目で決まる形は、紙と同じく、ポインタから PLACE_OFFSET だけ左上を左上にして置く
        placeAt: placing && stamp ? (paperAt(e, PLACE_OFFSET) ?? at) : at,
        grip: gripId === undefined ? null : (GRIPS.find(g => g.id === gripId)?.grip ?? {}),
        figure: gripEl?.dataset.figure !== undefined,
        point: pointEl ? Number(pointEl.dataset.point) : null,
        rotate: target.closest("[data-rotate]") !== null,
        item: target.closest<HTMLElement>("[data-item]")?.dataset.item ?? null,
        groupEdge: target.closest("[data-group-edge]") !== null,
        additive: modPressed(e),
      },
      {
        placing,
        shapes,
        selection: stage.selection,
        chosen,
        selected,
        can: { put: put.enabled, moveTo: moveTo.enabled, reshape: reshape.enabled, set: set.enabled },
      },
    )
    if (pressed.select) select(pressed.select)
    const d = pressed.drag
    if (!d) return
    if (d.kind !== "move" && d.kind !== "dragFrame") e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = d
    if (d.kind === "draw") setDrawn([d.start])
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (stamp && !drag.current) setHover(paperAt(e, PLACE_OFFSET))
    const d = drag.current
    if (d?.pointer !== e.pointerId) return
    if (e.buttons === 0) {
      finish()
      return
    }
    const at = paperAt(e)
    if (!at) return
    const by = { x: at.x - d.start.x, y: at.y - d.start.y }
    if (d.kind === "move") {
      if (!d.travelled && Math.hypot(by.x, by.y) < CLICK / stage.zoom) return
      d.travelled = true
      setShift({ ids: new Set(d.items.map(i => i.id)), by })
    } else if (d.kind === "dragFrame") {
      setDragFrame(spanOf(d.start, at))
    } else if (d.kind === "point") {
      // Shift で、となりの点から 45 度ずつの向きに丸める
      const around = pointsOnPaper(d.rect, d.rotation, d.points)
      const neighbour = around[d.index === 0 ? 1 : d.index - 1]
      const to = e.shiftKey && neighbour ? snappedTo45(neighbour, at) : at
      const moved = d.reframe({ rect: d.rect, rotation: d.rotation }, d.points, d.index, to, d.min)
      setLive({ item: d.item, rect: moved.rect, points: moved.points, rotation: moved.rotation })
    } else if (d.kind === "grip" && d.text) {
      setLive({ item: d.item, ...textGripped(catalog, { ...d, text: d.text }, by) })
    } else if (d.kind === "grip") {
      const keep = d.keep === "square" && !(e.ctrlKey || e.metaKey) ? "free" : d.keep
      const to = resizedRect(d.rect, d.rotation, d.grip, by, d.min, keep)
      setLive({ item: d.item, rect: to, withContent: isCorner(d.grip) && d.withContent })
    } else if (d.kind === "figure") {
      setLive({ item: d.shape.id, rect: rectOf(d.shape), figure: figureDragged(catalog, d, at) })
    } else if (d.kind === "rotate") {
      const rotation = rotatedTo(d.rotation, d.center, d.start, at, e.shiftKey ? 15 : undefined)
      setLive({ item: d.item, rect: d.rect, rotation })
    } else {
      // なぞる点は、自由な線ならすべて、それ以外は始めと今の 2 つ
      // 楕円・長方形は、Ctrl か Command を押していれば正円・正方形になるよう、縦横の長い方に揃える
      const end = squarable(catalog, d.item) && (e.ctrlKey || e.metaKey) ? squaredEnd(d.start, at) : at
      const line = lineRuleOf(catalog, d.item)
      setDrawn(now => (line !== NOT_LINE && line.drawn === "free" ? [...(now ?? [d.start]), at] : [d.start, end]))
    }
  }
  // 離したときに置く間（スクラップルックから掴んで運んでいる間など）は、離した所に置く（紙と同じく、ポインタから PLACE_OFFSET だけ左上を左上にする。置けたかを見て終えるのは運ぶ側）
  const onRelease = usePlacesOnRelease()
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d && onRelease && placing && stamp) {
      const at = paperAt(e, PLACE_OFFSET)
      if (at) placeDrawn(placing, [at])
      return
    }
    if (d?.pointer !== e.pointerId) return
    const l = live
    const points = drawn
    const moved = shift
    const swept = dragFrame
    finish()
    if (d.kind === "move") {
      if (d.travelled && moved) {
        // 動かす物を全部、1 つの画面の履歴の段で動かす
        moveTo.run({ moves: movesBy(d.items, moved.by) })
      } else if (d.items.length > 1) select([d.click]) // 複数を選んでいて、動かさずに離したら、押した物だけを選ぶ
    } else if (d.kind === "dragFrame") {
      if (swept && Math.hypot(swept.w, swept.h) >= CLICK / stage.zoom) {
        select(sweptSelection(shapes, d.base, swept))
      }
    } else if (d.kind === "point" && l?.points) {
      const shape = shapes.find(s => s.id === d.item)
      if (shape) {
        // 点と枠は 1 つのコマンドで変える（画面の履歴は 1 段）。枠を変えない点（吹き出しの尾の先）は項目だけ
        const on = { props: shapeProps(shape), size: d.rect, catalog }
        if (d.reframe === KEEP_FRAME) set.run({ items: [d.item], props: movedHandleProps(shape.item, l.points, on) })
        else
          reshape.run({
            item: d.item,
            rect: roundRect(l.rect),
            withContent: false,
            props: { ...movedHandleProps(shape.item, l.points, on), rotation: l.rotation ? l.rotation : null },
          })
      }
    } else if (d.kind === "grip" && l)
      reshape.run({
        item: d.item,
        rect: roundRect(l.rect),
        withContent: l.withContent === true,
        ...(l.fontSize === undefined ? {} : { props: { fontSize: l.fontSize } }),
      })
    else if (d.kind === "figure" && l?.figure) {
      const figure = slideFigureOf(catalog, l.figure)
      if (figure !== NO_FIGURE)
        reshape.run({
          item: d.shape.id,
          rect: roundRect(rectOf(l.figure)),
          withContent: false,
          figure: { w: figure.w, h: figure.h },
        })
    } else if (d.kind === "rotate" && l && l.rotation !== undefined && l.rotation !== d.rotation)
      set.run({ items: [d.item], props: { rotation: l.rotation === 0 ? null : l.rotation } })
    else if (d.kind === "draw" && points) placeDrawn(d.item, points)
  }
  // なぞった点 points に、置こうとしているアイテム item を置く（なぞれていなければ、置くときの大きさで始めの点に置く）
  const placeDrawn = (item: ItemId, points: readonly Point[]) => {
    if (page === NO_PAGE) return
    const scale = initialScaleOf(catalog, page.type, item) ?? 1
    const placed = drawnPlacement(catalog, item, points, stage.zoom, scale, placingProps)
    if (!placed) return
    if (writesText(catalog, item)) typeNext.current = true
    put.run({ item, ...placed })
  }
  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: finish,
    onPointerLeave: () => setHover(null),
    live,
    drawn,
    hover,
    shift,
    dragFrame,
  }
}
