// slide のレイヤーが描く物と、押したときと離したときに決める物: 押した所から始めるドラッグ、ドラッグの途中の様子を重ねた形、
// 複数を選んだときの全体の四角、選んだ 1 つ、ドラッグ枠で選ぶ物、なぞった点から置く四角と項目
import type { CoreCatalog, ItemId, PlacedShape, Point, Rect, Size } from "../../../plugin-api"
import {
  CANNOT_RESIZE,
  clamp,
  figureResizable,
  NO_FIGURE,
  NO_SIZE,
  placedSize,
  slideFigureOf,
  slideFigureResized,
  slideFigureStretchedBy,
  slideMinOf,
  slidePlaceSize,
  slideResized,
  slideScaleOf,
  stretchOf,
  writesSize,
} from "../../base"
import type { CurveJoin, CurvePoint } from "./curve"
import { withFrameFollowed } from "./frame-follow"
import {
  handlePointsOf,
  lineRuleOf,
  movedHandleProps,
  NOT_LINE,
  NOT_PLACED_ALONG,
  NOT_TEXT_ITEM,
  placedAlong,
  type Reframe,
  scalesText,
  selectionRuleOf,
  squarable,
  textItemRuleOf,
  writesText,
} from "./item-rules"
import { alignOf, vAlignOf } from "./props"
import {
  alignedFittedRect,
  drawnBoundsOf,
  drawnRect,
  fittedRect,
  type Grip,
  isCorner,
  type Keep,
  rectOf,
  resizedRect,
  rotationOf,
  round,
  roundRect,
  scaledFontSize,
  shapeProps,
  thinned,
  touches,
  unionOf,
} from "./rect"
import { CURVE, MIN_SIZE, ROTATES } from "./slide"
import { DEFAULT_FONT_SIZE, MAX_FONT_SIZE, MIN_FONT_SIZE, textBoxPad, textFitSize, textScaledSize } from "./text-fit"

// 押しただけとみなす動き（紙の上の px）と、自由な線の点の間引きの間
export const CLICK = 4
const THIN = 3

// ドラッグの途中の様子（離すまで、アクションは呼ばない）
export interface Live {
  item: string
  rect: Rect
  rotation?: number
  withContent?: boolean // 角を引いて、中身も拡大している（拡大率を持つ形）
  textProps?: Record<string, unknown> // 角を引いて変えている途中の、字の大きさと余白の項目（文字枠・吹き出し）
  points?: Point[] // つまみで動かしている途中の点（枠の中の割合。handlePointsOf）
  curvePoints?: CurvePoint[] // 曲線の点と曲がりのつまみを動かしている途中
  curveJoin?: CurveJoin
  figure?: PlacedShape // ピクトの角のつまみで、ピクトの大きさを変えている途中の形（figureDragged）
}

// アイテム item の一番小さい大きさ（幅と高さの大きい方。定義に無ければ MIN_SIZE）
function minSizeOf(catalog: CoreCatalog, item: string): number {
  const def = catalog.items.get(item)
  return def?.kind === "shape" && def.min ? Math.max(def.min.w, def.min.h) : MIN_SIZE
}

// 選んだ形 selected の、つまみ grip で止める大きさ: 高さのつまみは定義の高さで止め、拡大率を持つ形の辺は拡大率をかける
function gripMinOf(catalog: CoreCatalog, selected: PlacedShape, grip: Grip): number | Size {
  if (selectionRuleOf(catalog, selected.item).grips === "height") return scaledMinOf(catalog, selected.item, 1)
  return selected.scale !== undefined && !isCorner(grip)
    ? scaledMinOf(catalog, selected.item, selected.scale)
    : minSizeOf(catalog, selected.item)
}

// 箱の無い文字枠か（枠は字に合わせるので、四隅のつまみだけを出す）
export function isBareText(catalog: CoreCatalog, shape: PlacedShape): boolean {
  const rule = textItemRuleOf(catalog, shape.item)
  return rule !== NOT_TEXT_ITEM && !rule.look(shapeProps(shape)).box
}

// つまみ grip で大きさを変え始める枠。箱の無い文字枠の角は、高さを字に合わせた枠から始める（字の上下の空きを、字と一緒に拡大しない。寄せた辺は残す）
function gripRectOf(catalog: CoreCatalog, selected: PlacedShape, grip: Grip): Rect {
  const rect = rectOf(selected)
  const rule = textItemRuleOf(catalog, selected.item)
  if (rule === NOT_TEXT_ITEM || !isCorner(grip)) return rect
  const props = shapeProps(selected)
  const look = rule.look(props)
  if (look.box) return rect
  const { h } = textFitSize(typeof props.text === "string" ? props.text : "", look, rect.w)
  return alignedFittedRect(rect, rotationOf(selected), { w: rect.w, h }, alignOf(props.align), vAlignOf(props.vAlign))
}

// 拡大率 scale で描く形 item の、紙の上の一番小さい幅と高さ（base の slideMinOf。定義に無ければ minSizeOf に拡大率をかける）
function scaledMinOf(catalog: CoreCatalog, item: string, scale: number): number | Size {
  const min = slideMinOf(catalog, item, scale)
  return min === NO_SIZE ? minSizeOf(catalog, item) * scale : min
}

// 大きさが項目で決まる形 item を、項目 props で置いたときの大きさ（決まらなければ NO_SIZE）
export const stampSize = (catalog: CoreCatalog, item: ItemId, props: Record<string, unknown>) =>
  placedSize(catalog, { id: "", x: 0, y: 0, item, props } as PlacedShape)

// 引いている間と離したときに同じ向きと大きさを使う
export function drawnAlong(catalog: CoreCatalog, item: ItemId, from: Point, to: Point, zoom: number) {
  const moved = Math.hypot(to.x - from.x, to.y - from.y) >= CLICK / zoom
  const frame = placedAlong(catalog, item, from, to, moved, minSizeOf(catalog, item))
  const along = frame === NOT_PLACED_ALONG ? frame : { rect: roundRect(frame.rect), rotation: frame.rotation }
  return { moved, along } as const
}

// なぞった点 points に、置こうとしているアイテム item を置く四角と項目（なぞれていなければ、置くときの大きさで始めの点に。置かないなら null）。
// zoom はステージの倍率（押しただけとみなす動きと、自由な線の点の間引きの間を、紙の上の px にする）。
// given は置こうとしている物が持つ項目（スクラップトレイから置くスクラップなど）。大きさが項目で決まる形は、なぞらず、始めの点にその項目のまま置く。
// scale は、中身ごと拡大して描く形の、置いたときの拡大率（置くときの大きさと一番小さい大きさに、これをかける。ほかの形は 1）
export function drawnPlacement(
  catalog: CoreCatalog,
  item: ItemId,
  points: readonly Point[],
  zoom: number,
  scale: number,
  given?: Record<string, unknown>,
): { rect: Rect; props: Record<string, unknown> } | null {
  const def = catalog.items.get(item)
  const from = points[0]
  const to = points.at(-1)
  if (!from || !to || def?.kind !== "shape") return null
  if (writesSize(catalog, item)) {
    const props = given ?? {}
    const size = stampSize(catalog, item, props)
    return size === NO_SIZE ? null : { rect: roundRect({ x: from.x, y: from.y, ...size }), props }
  }
  // 根元から先へ引いて置くアイテム（矢印）は、引いた向きに回した枠（押しただけなら右向き）
  const { moved, along } = drawnAlong(catalog, item, from, to, zoom)
  if (along !== NOT_PLACED_ALONG) {
    const text = writesText(catalog, item) ? { text: "" } : {}
    return { rect: along.rect, props: along.rotation ? { ...text, rotation: along.rotation } : text }
  }
  const line = lineRuleOf(catalog, item)
  if (line !== NOT_LINE) {
    if (!moved) return null
    const dense = line.drawn === "free" ? thinned(points, THIN / zoom) : [from, to]
    const { rect, fractions } = drawnRect(dense.slice(0, 500), minSizeOf(catalog, item))
    const props = line.props(fractions)
    return { rect: roundRect(rect), props }
  }
  const size = slidePlaceSize(catalog, item, scale)
  const rect = moved
    ? drawnRect([from, to], scaledMinOf(catalog, item, scale)).rect
    : { x: from.x, y: from.y, ...(size === NO_SIZE ? def.size : size) }
  return { rect: roundRect(rect), props: writesText(catalog, item) ? { text: "" } : {} }
}

// 動かす物 items（動かす前の四角）を、紙の上で by だけ動かした先（位置は丸める）
export function movesBy(items: readonly { id: string; rect: Rect }[], by: Point): { item: string; at: Point }[] {
  return items.map(i => ({
    item: i.id,
    at: { x: round(i.rect.x + by.x), y: round(i.rect.y + by.y) },
  }))
}

// ドラッグ枠 swept で選ぶ物: 前の選び base に、枠にかかったアイテム（回した外枠で見る）を足したもの
export function sweptSelection(shapes: readonly PlacedShape[], base: readonly string[], swept: Rect): string[] {
  const hit = shapes.filter(s => touches(drawnBoundsOf(s), swept)).map(s => s.id)
  return [...base, ...hit.filter(id => !base.includes(id))]
}

// 描く形（ドラッグの途中のアイテムは、動かした先の枠・角度で。角のつまみなら文字の大きさも。枠で直す項目も、アクションと同じに直す）。shift は動かしている途中の、動かす物と動いた量
export function shownShapes(
  catalog: CoreCatalog,
  shapes: readonly PlacedShape[],
  shift: { ids: ReadonlySet<string>; by: Point } | null,
  live: Live | null,
): PlacedShape[] {
  return shapes.map(s => {
    if (shift?.ids.has(s.id)) return withFrameFollowed(catalog, s, { ...s, x: s.x + shift.by.x, y: s.y + shift.by.y })
    if (!live || live.item !== s.id) return s
    // ピクトの大きさを変えている形は、描く大きさを書き直す（描く形は外の大きさを w・h に持つ。rect.ts の sizedShapes）
    if (live.figure) {
      const sized = slideScaleOf(catalog, live.figure)
      return withFrameFollowed(
        catalog,
        s,
        sized === NO_SIZE ? live.figure : { ...live.figure, w: sized.outer.w, h: sized.outer.h },
      )
    }
    const props = shapeProps(s)
    // 拡大率を持つ形は、中身も拡大するなら拡大率を変える（base の slideResized）
    const scale =
      s.scale !== undefined && live.withContent
        ? { scale: slideResized(catalog, s, live.rect, true).scale ?? s.scale }
        : {}
    return withFrameFollowed(catalog, s, {
      ...s,
      ...live.rect,
      ...scale,
      props: {
        ...props,
        ...live.textProps,
        ...(live.rotation === undefined ? {} : { rotation: live.rotation }),
        ...(live.points ? movedHandleProps(s.item, live.points, { props, size: live.rect, catalog }) : {}),
        ...(live.curvePoints ? { points: live.curvePoints } : {}),
        ...(live.curveJoin ? { join: live.curveJoin === "open" ? null : live.curveJoin } : {}),
      },
    } as PlacedShape)
  })
}

// 複数を選んでいるとき（描く形 shown のうち selection にある物が 2 つ以上）の、全体を囲む四角と、バーに渡す物。そうでなければ null
export function groupOf(shown: readonly PlacedShape[], selection: readonly string[]) {
  const chosenShown = shown.filter(s => selection.includes(s.id))
  const groupRect = chosenShown.length > 1 ? unionOf(chosenShown.map(drawnBoundsOf)) : null
  return (
    groupRect && {
      rect: groupRect,
      subjects: chosenShown.map(s => ({ id: s.id, item: s.item, props: shapeProps(s) })),
    }
  )
}

// 選んだ 1 つのつまみとバーに渡す物（選んだ 1 つが無ければ null）: 回せるか（ケイパビリティ ROTATES）と、大きさを変えられる向き（base の stretch。箱の無い文字枠は角だけ）と、拡大率を持つかも
export function selectedItemOf(catalog: CoreCatalog, current: PlacedShape | undefined) {
  return current
    ? {
        id: current.id,
        rect: rectOf(current),
        rotation: rotationOf(current),
        kind: current.item,
        props: shapeProps(current),
        rotates: catalog.items.get(current.item)?.capabilities.includes(ROTATES) ?? false,
        stretch: isBareText(catalog, current) ? ("ratio" as const) : stretchOf(catalog, current.item, "slide"),
        scaled: current.scale !== undefined,
        // ピクトの大きさを変えられる形だけ、ピクトの角のつまみを出す
        figure: figureResizable(catalog, current) ? slideFigureOf(catalog, current) : NO_FIGURE,
      }
    : null
}

// ドラッグの途中で持つ物（押したときに決まり、離すまで持つ）
export type Drag =
  | {
      kind: "move"
      pointer: number
      items: readonly { id: string; rect: Rect }[]
      start: Point
      travelled: boolean
      click: string // 押したアイテム（複数を選んでいて、動かさずに離したら、これだけを選ぶ）
      onLine?: boolean // 押した所が、選んだ曲線の線の上（離すと点を足す。捕獲のあとでは押した要素が読めない）
    }
  | { kind: "dragFrame"; pointer: number; start: Point; base: readonly string[] }
  | {
      kind: "point"
      pointer: number
      start: Point
      item: string
      index: number
      rect: Rect
      rotation: number
      points: readonly Point[] // 動かす前の点（枠の中の割合）
      reframe: Reframe // 点を動かしたときの枠の出し直し（線は点に合わせ直し、吹き出しの尾の先は枠はそのまま）
      min: number
    }
  | {
      kind: "grip"
      pointer: number
      item: string
      start: Point
      rect: Rect
      rotation: number
      grip: Grip
      min: number | Size
      withContent: boolean // 角を引くと中身も拡大する（拡大率を持つ形の拡大率）
      text?: PlacedShape // 角を引くと字の大きさが変わる形（文字枠・吹き出し）。引く前の形
      keep: Keep // 角を引くとき: ratio は比を保つ形（スクラップ・拡大率を持つ形）、sum は文字枠と吹き出し（幅と高さの和の倍率で字を拡大し、枠は textGripped が字に合わせて決める）、square は楕円・長方形（Ctrl か Command で縦横をそろえられる）。across は上下の辺で真ん中の線を留める（矢印）
    }
  | { kind: "rotate"; pointer: number; item: string; start: Point; center: Point; rotation: number; rect: Rect }
  | { kind: "draw"; pointer: number; item: ItemId; start: Point }
  | { kind: "pen"; pointer: number; start: Point; again?: "close" | "finish" }
  | {
      kind: "curve"
      pointer: number
      start: Point
      item: string
      rect: Rect
      rotation: number
      points: readonly CurvePoint[]
      join: CurveJoin
      handle: { point: number; grip?: "in" | "out" }
      min: number
    }
  // ピクトを持つ形の、ピクトの角のつまみ（ピクトの大きさを変える。figureDragged）
  | { kind: "figure"; pointer: number; start: Point; shape: PlacedShape; grip: Grip }

// 文字枠・吹き出しの角のつまみを by だけ引いたときの、枠と項目: 字は枠の幅と高さの和の倍率で拡大し、枠は字が占める分だけ広げる（字の右と下の空きと、箱の余白は、引く前の大きさのまま）
export function textGripped(
  catalog: CoreCatalog,
  drag: Extract<Drag, { kind: "grip" }> & { text: PlacedShape },
  by: Point,
): { rect: Rect; textProps: Record<string, unknown> } {
  const { rect, rotation, grip } = drag
  const props = shapeProps(drag.text)
  const now = (props.fontSize as number | undefined) ?? DEFAULT_FONT_SIZE
  const scaled = resizedRect(rect, rotation, grip, by, drag.min, drag.keep)
  // 項目が持てない大きさにしない（離したとき、字を変えるアクションだけが断られて、枠だけが変わる）
  const fontSize = clamp(scaledFontSize(now, scaled.w, rect.w), MIN_FONT_SIZE, MAX_FONT_SIZE)
  const rule = textItemRuleOf(catalog, drag.text.item)
  if (rule === NOT_TEXT_ITEM) return { rect: scaled, textProps: { fontSize } }
  const look = rule.look(props)
  const textProps = { fontSize, ...(look.box ? { pad: textBoxPad(look) } : {}) }
  const text = typeof props.text === "string" ? props.text : ""
  const size = textScaledSize(text, look, rule.look({ ...props, ...textProps }), rect)
  // 縮めても、下限（初めから下限より小さい枠は、今の大きさ）を割らない
  const least = typeof drag.min === "number" ? { w: drag.min, h: drag.min } : drag.min
  const held = { w: Math.max(size.w, Math.min(least.w, rect.w)), h: Math.max(size.h, Math.min(least.h, rect.h)) }
  return { rect: fittedRect(rect, rotation, held, grip), textProps }
}

// ピクトの角のつまみを start から at へ動かしたときの形（ピクトは真ん中にあるので幅は両側へ変わり、上の角ならピクトの下の辺を保つ）。
// 動かした量は、形の角度を戻して拡大率で割る（ピクトの大きさは拡大率をかける前の大きさ）
export function figureDragged(catalog: CoreCatalog, drag: Extract<Drag, { kind: "figure" }>, at: Point): PlacedShape {
  const { shape, grip } = drag
  const scale = shape.scale ?? 1
  const turn = (-rotationOf(shape) * Math.PI) / 180
  const dx = at.x - drag.start.x
  const dy = at.y - drag.start.y
  const by = {
    x: (dx * Math.cos(turn) - dy * Math.sin(turn)) / scale,
    y: (dx * Math.sin(turn) + dy * Math.cos(turn)) / scale,
  }
  const corner = { x: grip.left ? "left" : "right", y: grip.top ? "top" : "bottom" } as const
  const size = slideFigureStretchedBy(catalog, shape, corner, by)
  if (size === CANNOT_RESIZE) return shape
  const next = slideFigureResized(
    catalog,
    shape,
    { w: Math.max(1, Math.round(size.w)), h: Math.max(1, Math.round(size.h)) },
    corner,
  )
  return next === CANNOT_RESIZE ? shape : next
}

// 押した所: 紙の上の点 at と、置こうとしている形を置き始める点 placeAt（大きさが項目で決まる形は、ポインタから左上へ離した所）、
// 押したつまみ grip（大きさのつまみの Grip）・線の点の番号 point・回すつまみ rotate・アイテム item・複数を選んだ全体の縁 groupEdge（どれも押していなければ null か false）と、
// 選びに足す・外す押しか additive（Ctrl、Mac は Command）
export interface Press {
  pointer: number
  at: Point
  placeAt: Point
  grip: Grip | null
  figure: boolean // 押したつまみが、ピクトを持つ形のピクトの角
  point: number | null
  curvePoint: number | null
  curveGrip: "in" | "out" | null
  rotate: boolean
  item: string | null
  groupEdge: boolean
  additive: boolean
}

// 押したときの slide のレイヤーの様子: 置こうとしているアイテム placing（無ければ null）、描く形 shapes、選び selection、選んでいるアイテム chosen（重ねの順）と、
// 1 つだけ選んでいるときのそれ selected、押せるコマンド（置く put・動かす moveTo・大きさを変える reshape・項目を変える set）
export interface PressScene {
  placing: ItemId | null
  shapes: readonly PlacedShape[]
  selection: readonly string[]
  chosen: readonly PlacedShape[]
  selected: PlacedShape | undefined
  can: { put: boolean; moveTo: boolean; reshape: boolean; set: boolean }
}

// 押した所 press から、始めるドラッグ drag（始めないなら null）と、押したときに選ぶ物 select（選びを変えないなら無い）を決める。
// 置こうとしている間は置く。選んだ 1 つのつまみ・線の点・回すつまみはその形を変え、アイテム（と複数を選んだ全体の縁）は選んで動かし、何も無い所からはドラッグ枠で選ぶ。
// 選びに足す・外す押しでアイテムを押したら、選びを変えるだけ
export function dragOnPress(
  catalog: CoreCatalog,
  press: Press,
  scene: PressScene,
): { drag: Drag | null; select?: readonly string[] } {
  const { pointer, at } = press
  const { selected, selection, chosen, can } = scene
  if (scene.placing) {
    if (!can.put) return { drag: null }
    if (scene.placing === CURVE.id) return { drag: { kind: "pen", pointer, start: at } }
    return { drag: { kind: "draw", pointer, item: scene.placing, start: press.placeAt } }
  }
  if (press.grip && press.figure && selected && can.reshape)
    return { drag: { kind: "figure", pointer, start: at, shape: selected, grip: press.grip } }
  if (press.grip && selected && can.reshape)
    return {
      drag: {
        kind: "grip",
        pointer,
        item: selected.id,
        start: at,
        rect: gripRectOf(catalog, selected, press.grip),
        rotation: rotationOf(selected),
        grip: press.grip,
        // 拡大率を持つ形の辺は枠を変える（中身を描く大きさが一番小さい大きさより小さくならないよう、base の slideMinOf の幅と高さで止める）
        min: gripMinOf(catalog, selected, press.grip),
        withContent: selected.scale !== undefined,
        ...(scalesText(catalog, selected.item) && isCorner(press.grip) ? { text: selected } : {}),
        keep: scalesText(catalog, selected.item)
          ? "sum"
          : stretchOf(catalog, selected.item, "slide") === "ratio" || selected.scale !== undefined
            ? "ratio"
            : selectionRuleOf(catalog, selected.item).grips === "height"
              ? "across"
              : squarable(catalog, selected.item)
                ? "square"
                : "free",
      },
    }
  if (press.curvePoint !== null && selected && can.reshape && can.set)
    return {
      drag: {
        kind: "curve",
        pointer,
        start: at,
        item: selected.id,
        rect: rectOf(selected),
        rotation: rotationOf(selected),
        points: (shapeProps(selected).points as CurvePoint[] | undefined) ?? [],
        join: shapeProps(selected).join === "closed" ? "closed" : "open",
        handle: { point: press.curvePoint, ...(press.curveGrip ? { grip: press.curveGrip } : {}) },
        min: minSizeOf(catalog, selected.item),
      },
    }
  if (press.point !== null && selected && can.reshape && can.set)
    return {
      drag: {
        kind: "point",
        pointer,
        start: at,
        item: selected.id,
        index: press.point,
        rect: rectOf(selected),
        rotation: rotationOf(selected),
        ...handlePointsOf(selected.item, { props: shapeProps(selected), size: rectOf(selected), catalog }),
        min: minSizeOf(catalog, selected.item),
      },
    }
  if (press.rotate && selected && can.set) {
    const rect = rectOf(selected)
    return {
      drag: {
        kind: "rotate",
        pointer,
        item: selected.id,
        start: at,
        center: { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 },
        rotation: rotationOf(selected),
        rect,
      },
    }
  }
  const shape = press.item === null ? undefined : scene.shapes.find(s => s.id === press.item)
  // 選びに足す・外す押し（図のページの選び方と同じ。base の modPressed）
  if (shape && press.additive)
    return {
      drag: null,
      select: selection.includes(shape.id) ? selection.filter(i => i !== shape.id) : [...selection, shape.id],
    }
  // 選んだ物の全体の縁を押したら、選んだ物を一緒に動かす
  const grabbed = shape ?? (press.groupEdge && chosen.length > 1 ? chosen.at(-1) : undefined)
  if (grabbed) {
    const held = selection.includes(grabbed.id)
    const select = held ? {} : { select: [grabbed.id] }
    if (!can.moveTo) return { drag: null, ...select }
    const group = held ? chosen : [grabbed]
    return {
      drag: {
        kind: "move",
        pointer,
        items: group.map(s => ({ id: s.id, rect: rectOf(s) })),
        start: at,
        travelled: false,
        click: grabbed.id,
      },
      ...select,
    }
  }
  // 何も無い所からドラッグ枠（選びに足す押しなら、今の選びに足す）
  return {
    drag: { kind: "dragFrame", pointer, start: at, base: press.additive ? selection : [] },
    ...(press.additive ? {} : { select: [] }),
  }
}
