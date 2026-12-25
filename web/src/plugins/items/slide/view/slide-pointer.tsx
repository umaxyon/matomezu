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
  NO_STATE,
  type PlacedShape,
  type Point,
  type Rect,
  type Size,
  type StageView,
} from "../../../../plugin-api"
import {
  isEditable,
  useActions,
  useCommand,
  useCoreCatalog,
  usePluginState,
  useReadPluginState,
  useResetPluginState,
  useSetPluginState,
  useToPaper,
} from "../../../../plugin-api/ui"
import { NO_FIGURE, PLACE_OFFSET, slideFigureOf } from "../../../base"
import { modPressed, usePlacesOnRelease } from "../../../base/ui"
import { initialScaleOf } from "../actions"
import { SLIDE_CURVE_FINISH, SLIDE_MOVE_TO, SLIDE_PUT, SLIDE_RESHAPE, SLIDE_SET } from "../commands"
import {
  addedCurvePoint,
  curveJoinOf,
  curvePointsOf,
  MAX_CURVE_POINTS,
  movedCurveHandle,
  type PenPoint,
  refittedCurve,
  toggledKind,
  withSmoothGrips,
} from "../curve"
import { CURVE_DRAW, CURVE_POINT_PICK, type CurveDraw } from "../curve-draw"
import { KEEP_FRAME, lineRuleOf, movedHandleProps, NOT_LINE, squarable, writesText } from "../item-rules"
import { kit } from "../kit"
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
  fractionIn,
  isCorner,
  pointsOnPaper,
  rectOf,
  resizedRect,
  rotatedTo,
  rotationOf,
  roundRect,
  shapeProps,
  snappedTo45,
  spanOf,
  squaredEnd,
} from "../rect"
import { ADDED_EDIT } from "../scope"
import { CURVE } from "../slide"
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
  pen: PenPoint[] | null
  penJoin: "open" | "closed"
  penHover: Point | null
  drawingCurve: boolean
  hover: Point | null // 押して置く形を置こうとしている間の、押すと置く左上（紙の上）
  shift: { ids: ReadonlySet<string>; by: Point } | null // 動かしている途中の、動かす物と動いた量
  dragFrame: Rect | null // ドラッグ枠の途中の四角（紙の上）
}

// SlidePageView が決めた物: 描くページと形、選んでいる物、置こうとしている形（placing。stamp はなぞらずに押した所に置く形か）とその項目
interface PointerOn {
  stage: StageView
  page: ItemPage | typeof NO_PAGE
  paper: Size
  shapes: readonly PlacedShape[]
  chosen: readonly PlacedShape[]
  selected: PlacedShape | undefined
  placing: ItemId | null
  stamp: boolean
  placingProps: Readonly<Record<string, unknown>> | undefined
  paperAt: LayerPoints["paperAt"]
}

const onPaper = (at: Point, paper: Size) => at.x >= 0 && at.y >= 0 && at.x <= paper.w && at.y <= paper.h

const drawNow = (read: () => CurveDraw | typeof NO_STATE) => {
  const now = read()
  return now === NO_STATE ? null : now
}

export function useSlidePointer({
  stage,
  page,
  paper,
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
  const finishCurve = useCommand(SLIDE_CURVE_FINISH.id)
  const finishCurveRef = useRef(finishCurve)
  finishCurveRef.current = finishCurve
  const moveTo = useCommand(SLIDE_MOVE_TO.id)
  const reshape = useCommand(SLIDE_RESHAPE.id)
  const set = useCommand(SLIDE_SET.id)
  const drag = useRef<Drag | null>(null)
  const placingCurve = useRef(false)
  const [live, setLive] = useState<Live | null>(null)
  const [drawn, setDrawn] = useState<Point[] | null>(null) // 置こうとしてなぞっている途中の点（紙の上）
  const [hover, setHover] = useState<Point | null>(null) // 押して置く形を置こうとしている間の、押すと置く左上（紙の上）
  const [penHover, setPenHover] = useState<Point | null>(null)
  const [shift, setShift] = useState<{ ids: ReadonlySet<string>; by: Point } | null>(null) // 動かしている途中の、動かす物と動いた量
  const [dragFrame, setDragFrame] = useState<Rect | null>(null) // ドラッグ枠の途中の四角（紙の上）
  const typeNext = useRef(false) // 置いた文字枠で、そのまま文字を打つ
  const drawState = usePluginState(kit, CURVE_DRAW)
  const drawing = drawState === NO_STATE ? null : drawState
  const readDraw = useReadPluginState(kit, CURVE_DRAW)
  const setDraw = useSetPluginState(kit, CURVE_DRAW)
  const resetDraw = useResetPluginState(kit, CURVE_DRAW)
  const readPick = useReadPluginState(kit, CURVE_POINT_PICK)
  const setPick = useSetPluginState(kit, CURVE_POINT_PICK)
  const resetPick = useResetPluginState(kit, CURVE_POINT_PICK)
  const pageId = page === NO_PAGE ? null : page.id
  const drawingCurve = placing === CURVE.id
  const drawApi = useRef({ readDraw, setDraw, resetDraw })
  drawApi.current = { readDraw, setDraw, resetDraw }
  const drawOf = () => drawNow(drawApi.current.readDraw)

  // 置いたばかりの字を書くアイテム（文字枠・吹き出し）が選ばれたら、そのまま文字を書く
  useEffect(() => {
    if (typeNext.current && selected && writesText(catalog, selected.item)) {
      typeNext.current = false
      setEditing(ADDED_EDIT)
    }
  }, [selected, setEditing, catalog])

  useEffect(() => {
    const pick = readPick()
    if (pick === NO_STATE) return
    if (stage.selection.length !== 1 || stage.selection[0] !== pick.item) resetPick()
  }, [stage.selection, readPick, resetPick])

  const finish = () => {
    drag.current = null
    setLive(null)
    setDrawn(null)
    setShift(null)
    setDragFrame(null)
  }
  useEffect(() => {
    // Only the layer that is placing the curve starts or ends the pen. A binder background layer is not placing, and must not clear it.
    if (placing === CURVE.id && pageId) {
      placingCurve.current = true
      const draw = drawNow(drawApi.current.readDraw)
      if (draw && draw.page !== pageId) {
        if (draw.points.length >= 2) finishCurveRef.current.run()
        else drawApi.current.resetDraw()
      }
      const now = drawNow(drawApi.current.readDraw)
      if (!now || now.page !== pageId) drawApi.current.setDraw({ page: pageId, points: [], join: "open" })
      return
    }
    if (!placingCurve.current) return
    placingCurve.current = false
    const draw = drawNow(drawApi.current.readDraw)
    if (!draw) return
    if (draw.points.length >= 2) finishCurveRef.current.run()
    else drawApi.current.resetDraw()
  }, [placing, pageId])
  useEffect(
    () => () => {
      if (!placingCurve.current) return
      placingCurve.current = false
      const draw = drawNow(drawApi.current.readDraw)
      if (!draw) return
      if (draw.points.length >= 2) finishCurveRef.current.run()
      else drawApi.current.resetDraw()
    },
    [],
  )
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || stage.pans) return
    const target = e.target as Element
    if (target.closest("[data-bar]") || isEditable(target)) return
    e.currentTarget.focus({ preventScroll: true }) // 消すキーは、このビューが焦点を持つ間に効く
    const at = paperAt(e)
    if (!at) return
    const removeEl = target.closest<HTMLElement>("[data-curve-remove]")
    if (removeEl && selected?.item === CURVE.id && reshape.enabled) {
      e.preventDefault()
      const pick = readPick()
      if (pick !== NO_STATE) {
        const points = curvePointsOf(shapeProps(selected))
        const next = points.filter((_, i) => i !== pick.index)
        if (next.length >= 2) {
          const fitted = refittedCurve(rectOf(selected), rotationOf(selected), next, curveJoinOf(shapeProps(selected)))
          reshape.run({
            item: selected.id,
            rect: roundRect(fitted.rect),
            withContent: false,
            props: { points: fitted.points, rotation: null },
          })
          resetPick()
        }
      }
      finish()
      return
    }
    const gripEl = target.closest<HTMLElement>("[data-grip]")
    const gripId = gripEl?.dataset.grip
    const pointEl = target.closest<HTMLElement>("[data-point]")
    const curveEl = target.closest<HTMLElement>("[data-curve-point]")
    const gripSide = curveEl?.dataset.curveGrip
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
        curvePoint: curveEl ? Number(curveEl.dataset.curvePoint) : null,
        curveGrip: gripSide === "in" || gripSide === "out" ? gripSide : null,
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
    if (
      d.kind === "move" &&
      selected?.item === CURVE.id &&
      selected.id === (target.closest<HTMLElement>("[data-item]")?.dataset.item ?? selected.id) &&
      target.closest("[data-curve-line]")
    )
      d.onLine = true
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = d
    if (d.kind === "draw") setDrawn([d.start])
    if (d.kind === "pen" && pageId) {
      const draw = drawOf() ?? { page: pageId, points: [], join: "open" as const }
      const near = (p: Point) => Math.hypot(p.x - at.x, p.y - at.y) < (CLICK * 2) / stage.zoom
      const first = draw.points[0]
      const last = draw.points.at(-1)
      if (first && draw.points.length >= 2 && near(first.at)) d.again = "close"
      else if (last && draw.points.length >= 2 && near(last.at)) d.again = "finish"
      else if (draw.points.length < MAX_CURVE_POINTS)
        setDraw({ ...draw, page: pageId, points: [...draw.points, { at, kind: "corner" }] })
    }
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (stamp && !drag.current) setHover(paperAt(e, PLACE_OFFSET))
    if (drawingCurve) {
      const at = paperAt(e)
      setPenHover(at && onPaper(at, paper) ? at : null)
    }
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
    } else if (d.kind === "pen") {
      if (d.again) return
      const draw = drawOf()
      if (!draw) return
      const last = draw.points.at(-1)
      if (!last) return
      if (Math.hypot(at.x - d.start.x, at.y - d.start.y) < CLICK / stage.zoom) return
      const next = [...draw.points.slice(0, -1), withSmoothGrips(last, at)]
      setDraw({ ...draw, points: next })
    } else if (d.kind === "curve") {
      if (Math.hypot(at.x - d.start.x, at.y - d.start.y) < CLICK / stage.zoom) return
      const to = fractionIn(d.rect, d.rotation, at)
      const moved = movedCurveHandle(d.points, d.handle, to)
      const fitted = refittedCurve(d.rect, d.rotation, moved, d.join, d.min)
      setLive({ item: d.item, rect: fitted.rect, curvePoints: fitted.points, curveJoin: d.join, rotation: 0 })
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
      } else if (d.items.length > 1)
        select([d.click]) // 複数を選んでいて、動かさずに離したら、押した物だけを選ぶ
      else if (d.onLine && selected?.item === CURVE.id && reshape.enabled) {
        const at = paperAt(e)
        if (at) {
          const props = shapeProps(selected)
          const local = fractionIn(rectOf(selected), rotationOf(selected), at)
          const size = { w: selected.w ?? 0, h: selected.h ?? 0 }
          const added = addedCurvePoint(curvePointsOf(props), curveJoinOf(props), size, {
            x: local.x * size.w,
            y: local.y * size.h,
          })
          if (added) {
            const fitted = refittedCurve(rectOf(selected), rotationOf(selected), added, curveJoinOf(props))
            reshape.run({
              item: selected.id,
              rect: roundRect(fitted.rect),
              withContent: false,
              props: { points: fitted.points, rotation: null },
            })
            resetPick()
          }
        }
      }
    } else if (d.kind === "dragFrame") {
      if (swept && Math.hypot(swept.w, swept.h) >= CLICK / stage.zoom) {
        select(sweptSelection(shapes, d.base, swept))
      }
    } else if (d.kind === "pen") {
      const at = paperAt(e)
      const draw = drawOf() ?? (pageId ? { page: pageId, points: [], join: "open" as const } : null)
      if (!at || !draw) return
      if (d.again && Math.hypot(at.x - d.start.x, at.y - d.start.y) < CLICK / stage.zoom) {
        if (d.again === "close") setDraw({ ...draw, join: "closed" })
        finishCurve.run()
        return
      }
    } else if (d.kind === "curve") {
      const shape = shapes.find(s => s.id === d.item)
      const movedFar =
        Math.hypot((paperAt(e)?.x ?? d.start.x) - d.start.x, (paperAt(e)?.y ?? d.start.y) - d.start.y) >=
        CLICK / stage.zoom
      if (shape && movedFar && l?.curvePoints) {
        reshape.run({
          item: d.item,
          rect: roundRect(l.rect),
          withContent: false,
          props: { points: l.curvePoints, rotation: null },
        })
      } else if (shape && !movedFar && !d.handle.grip && reshape.enabled) {
        const points = curvePointsOf(shapeProps(shape))
        const current = points[d.handle.point]
        if (current) {
          const next = points.map((p, i) =>
            i === d.handle.point
              ? toggledKind(p, points[i - 1], points[i + 1] ?? (d.join === "closed" ? points[0] : undefined))
              : p,
          )
          const fitted = refittedCurve(d.rect, d.rotation, next, d.join, d.min)
          reshape.run({
            item: d.item,
            rect: roundRect(fitted.rect),
            withContent: false,
            props: { points: fitted.points, rotation: null },
          })
        }
        setPick({ item: d.item, index: d.handle.point })
      } else if (!d.handle.grip) setPick({ item: d.item, index: d.handle.point })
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
        ...(l.textProps === undefined ? {} : { props: l.textProps }),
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
  const shownDraw = drawing && pageId && drawing.page === pageId ? drawing : null
  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: finish,
    onPointerLeave: () => {
      setHover(null)
      setPenHover(null)
    },
    live,
    drawn,
    pen: shownDraw?.points ?? null,
    penJoin: shownDraw?.join ?? "open",
    penHover,
    drawingCurve,
    hover,
    shift,
    dragFrame,
  }
}
