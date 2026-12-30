// アンカーを付けた物の探索: 立てる先（アンカーの物か紙 PAPER）を描いた所と、押した所・囲んだ四角・字の Range から、アンカーの付いた物と画面区画を探す。
// 字を iframe の中に描くビューは、iframe の要素を字のアンカーにし、Range は iframe の文書の物を返す（位置は utils/iframes.tsx の screenRect で、いちばん外の窓の位置にして測る）

import type { RefObject } from "react"
import { type Anchor, type BirdRange, isIdAnchor, isRangeAnchor, isSpanAnchor } from "../../../core/annotation"
import type { Point, Rect, Size } from "../../../core/geom"
import { NO_STAGE } from "../../../core/stage"
import { GONE, type TextSpan } from "../../../core/text-span"
import type { OpenedPlace } from "../../../store/dialogs"
import { anchorKey } from "../utils/anchors"
import { FLOATING_ATTR } from "../utils/floating"
import { type ScreenRect, screenRect } from "../utils/iframes"
import type { ScreenBox } from "../utils/screen-box"
import { stageElement } from "../utils/stage-element"
import { ANCHOR_ATTR, type Anchored, type Anchors, type HeldRegion, NOT_IN_BOX_ATTR, REGION_ATTR } from "./anchor-table"
import type { HeldText } from "./anchor-text"
import {
  boxOfRange,
  chainNamed,
  chainUp,
  holds,
  innermost,
  type RangePlace,
  type RegionMeasure,
  rangeOfBox,
  type ScreenNamed,
} from "./bird-range"
import type { Gathered } from "./gathered-table"
import { inStandLayer } from "./layer"
import { revealablesAround } from "./revealable"
import { seenBoxIn } from "./seen-box"
import { type SeenThrough, seenThrough, unionRect } from "./stand-place"

// スタンドと枠を立てる先: アンカーの物か、開いているページの紙 PAPER（行き先がページそのものの郵便の鳥と枠など）。
// 紙はアンカーではない（押した物・四角で囲んだ物としては拾わず、アノテーションも付かない）
export const PAPER = { paper: true } as const
export type StandOn = Anchor | typeof PAPER
export const isPaper = (on: StandOn): on is typeof PAPER => on === PAPER
export const onKey = (on: StandOn): string => (isPaper(on) ? "paper" : anchorKey(on))

// 要素 el そのものにアンカーが付いているか
export const isAnchored = (el: Element | null | undefined): boolean => el?.hasAttribute(ANCHOR_ATTR) === true

// 要素 el か、その外側で一番近い、アンカーの付いた物（無ければ undefined）
export function anchoredAt(el: Element | null): Anchored | undefined {
  const at = el?.closest(`[${ANCHOR_ATTR}]`)
  return at ? anchored(at) : undefined
}
const anchored = (el: Element): Anchored => ({ id: el.getAttribute(ANCHOR_ATTR) ?? "", el })

// anchoredAt の物の id
export function anchorOf(el: Element | null): string | undefined {
  return anchoredAt(el)?.id
}

// 見えている所 b を 1px 広げた物（見えている所と物の縁が同じ所で、丸めの差で外れないため）
const grown = (b: ScreenBox): ScreenBox => ({
  left: b.left - 1,
  top: b.top - 1,
  right: b.right + 1,
  bottom: b.bottom + 1,
})

// ステージのビュー view の中で、四角 box に全部入った、アンカーの付いた物（入れ子なら一番外の物だけ）。
// 隠れた物（物を囲むはみ出しを切る要素・Revealable（中のスクロールなど）の外にかかる物と、inert の中の物）は入らない。
// スタンドのレイヤーの中と、四角で拾わない物（NOT_IN_BOX）は除く
export function anchoredInBox(view: Element, box: ScreenBox): Anchored[] {
  const within = (r: ScreenBox, b: ScreenBox) =>
    r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom
  const inside = [...view.querySelectorAll(`[${ANCHOR_ATTR}]`)].filter(el => {
    if (inStandLayer(el) || el.hasAttribute(NOT_IN_BOX_ATTR)) return false
    const r = el.getBoundingClientRect()
    if (r.width + r.height === 0 || !within(r, box)) return false
    const seen = seenBoxIn(el, view)
    return seen !== null && within(r, grown(seen))
  })
  const outer = inside.filter(el => {
    for (let up = el.parentElement?.closest(`[${ANCHOR_ATTR}]`); up; up = up.parentElement?.closest(`[${ANCHOR_ATTR}]`))
      if (inside.includes(up)) return false
    return true
  })
  return outer.map(anchored).filter(a => a.id !== "")
}
// anchoredInBox の物の id（同じ物は 1 つ）
export const anchorsInBox = (view: Element, box: ScreenBox): string[] => [
  ...new Set(anchoredInBox(view, box).map(a => a.id)),
]

// ステージのビュー view の中で、四角 box を丸ごと含む、アンカーの付いた物のうち一番内側の物（無ければ undefined。押したときの anchoredAt の四角版）。
// スタンドのレイヤーの中と、四角がその物の隠れた所（はみ出しを切る要素・Revealable の外）にかかる物と、inert の中の物は除く。
// 四角で拾わない物（NOT_IN_BOX）も、含む物としては拾う（その物の中だけを囲んだのだから）
export function anchoredAroundBox(view: Element, box: ScreenBox): Anchored | undefined {
  const covers = (r: ScreenBox) =>
    r.left <= box.left && r.right >= box.right && r.top <= box.top && r.bottom >= box.bottom
  const around = [...view.querySelectorAll(`[${ANCHOR_ATTR}]`)].filter(el => {
    if (inStandLayer(el) || !covers(el.getBoundingClientRect())) return false
    const seen = seenBoxIn(el, view)
    return seen !== null && covers(grown(seen))
  })
  const inner = around.find(el => !around.some(other => other !== el && el.contains(other)))
  return inner && anchored(inner)
}

// ステージ stage の表示領域（ステージのビューの要素）と、その中で id のアンカーが付いた要素（どちらか無ければ null。
// アンカーの表はステージの中にあるので、ステージの外の物は、付けた属性で探す）
export function anchorElementIn(stage: string, id: string): { view: Element; el: Element } | null {
  const view = stageElement(stage)
  const el = view?.querySelector(`[${ANCHOR_ATTR}="${CSS.escape(id)}"]`)
  return view && el ? { view, el } : null
}

// アンカーの物を描いた所: 囲む要素（Revealable を探す・大きさを見張る）と、測る箱（物の要素か、スパンの字の Range）
export interface Place {
  el: Element
  boxes: readonly (Element | Range)[]
  rects?: readonly ScreenRect[] // 要素や字でない所（鳥レンジ）の、測った画面の四角
  regions?: ReadonlyMap<Element, ScreenRect> // 鳥レンジを持つ画面区画の要素と、見えている中の箱（Revealable と同じく、見える所を切る）
  hover: boolean // 乗せている間だけ立てる字のアンカーの上か
}

// アンカーの表 anchors の、立てる先 anchor（アンカーの物か紙）を描いた所（描いていなければ undefined）
export function placeOf(anchors: Anchors, anchor: StandOn): Place | undefined {
  if (isPaper(anchor)) {
    const el = anchors.paper()
    return el && { el, boxes: [el], hover: false }
  }
  if (isIdAnchor(anchor)) {
    const el = anchors.element(anchor)
    return el && { el, boxes: [el], hover: false }
  }
  if (isRangeAnchor(anchor)) return rangePlaceOf(anchors, anchor)
  if (!isSpanAnchor(anchor)) return undefined
  const all = anchors.texts(anchor.field)
  const held = all.find(h => h.stands === "always") ?? all[0]
  const boxes = held ? rangesIn(held, anchor) : []
  return held && boxes.length > 0 ? { el: held.el, boxes, hover: held.stands === "hover" } : undefined
}

// 画面区画の要素 el を測った値（枠とスクロールバーを除いた中の箱と、スクロール）
function measureRegion(el: Element, name: string): RegionMeasure {
  const r = screenRect(el)
  return {
    name,
    left: r.left + el.clientLeft,
    top: r.top + el.clientTop,
    width: el.clientWidth,
    height: el.clientHeight,
    scrollLeft: el.scrollLeft,
    scrollTop: el.scrollTop,
    scrollWidth: el.scrollWidth,
    scrollHeight: el.scrollHeight,
  }
}

// 描いている画面区画に、すぐ外の区画を付けた物
type HeldNode = HeldRegion & { parent?: HeldNode }
function nodesOf(held: readonly HeldRegion[]): HeldNode[] {
  const nodes: HeldNode[] = held.map(h => ({ ...h }))
  for (const n of nodes) {
    const up = n.el.parentElement?.closest(`[${REGION_ATTR}]`)
    const parent = up ? nodes.find(o => o.el === up) : undefined
    if (parent) n.parent = parent
  }
  return nodes
}

// ビュー view の中で四角 box を囲んだ所: box を丸ごと含む一番内の画面区画から外へ、画面を名乗る区画までの鳥レンジと、その画面（無ければ undefined）。
// 外の区画のスクロールで切られて見えない所は、含むと数えない（画面を名乗る区画までの、外の区画も全部 box を含む物だけを見る）。
// スタンドのレイヤーの中の区画と、view の中に浮いた窓（FLOATING_WINDOW の印の物）に掛かる四角は拾わない
export function screenRangeIn(
  view: Element,
  held: readonly HeldRegion[],
  box: ScreenBox,
): { screen: ScreenNamed; range: RangePlace } | undefined {
  const floating = [...view.querySelectorAll(`[${FLOATING_ATTR}]`)]
  const overlaps = (r: DOMRect) => r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top
  if (floating.some(el => overlaps(el.getBoundingClientRect()))) return undefined
  const holding = nodesOf(held).filter(
    h =>
      view.contains(h.el) &&
      !inStandLayer(h.el) &&
      chainUp(h)?.chain.every(c => holds(measureRegion(c.el, c.name), box)),
  )
  const inner = innermost(holding)
  const up = inner && chainUp(inner)
  if (!up) return undefined
  const range = rangeOfBox(
    box,
    up.chain.map(c => measureRegion(c.el, c.name)),
  )
  return range ? { screen: up.screen, range } : undefined
}

// 鳥レンジ range を描いた所: 名前の並びが regions と同じ区画の連なりが 1 つだけ描かれていれば、その一番内の区画の中の四角（無いか 2 つ以上なら undefined）
function rangePlaceOf(anchors: Anchors, range: BirdRange): Place | undefined {
  const chain = chainNamed(nodesOf(anchors.regions()), range)
  if (!chain) return undefined
  const measured = chain.map(c => measureRegion(c.el, c.name))
  const box = boxOfRange(range, measured)
  const inner = chain[chain.length - 1] as HeldRegion
  return box
    ? {
        el: inner.el,
        boxes: [],
        rects: [{ left: box.left, top: box.top, width: box.right - box.left, height: box.bottom - box.top }],
        regions: new Map(chain.map((c, i) => [c.el, measured[i] as RegionMeasure])),
        hover: false,
      }
    : undefined
}

// 字のアンカー held の上の、今の字の位置のスパン span の字を描いた所（描いた字に無ければ空）
export function rangesIn(held: HeldText, span: TextSpan): readonly Range[] {
  const drawn = held.toDrawn(span)
  return drawn === GONE ? [] : held.rangesOf(drawn)
}

export interface StandContext {
  place: OpenedPlace
  frame: RefObject<HTMLElement | null> | undefined // ダイアログの枠か道具を使うスクリーンが包むなら、その表示領域の要素
  anchors: Anchors
  gathered: Gathered // 縁にまとめるマークポインタ
  layer: HTMLDivElement | null
  setLayer: (el: HTMLDivElement | null) => void
}

// 開いた所の表示領域の要素（ダイアログとスクリーンなら渡された枠の要素、ステージならステージのビューの要素。無ければ null）
export function viewOf(ctx: StandContext): Element | null {
  if (ctx.frame) return ctx.frame.current
  return ctx.place.stage !== NO_STAGE ? stageElement(ctx.place.stage) : null
}

// 測ったアンカー: 要素をまとめて囲む四角（rect）と、要素を囲む Revealable と、鳥レンジを持つ画面区画の見える所（clip。lost は、中の並びごと外へ出たときの並びの四角。測らないか、囲む物が無ければ null）と、形の点（path。layer の左上から。形が無ければ null）と、
// layer（スタンドを置ける範囲）の大きさ（area。アンカーが動かずに範囲の幅だけが変わっても、置き直すため）
export interface Measured {
  rect: Rect
  clip: SeenThrough | null
  path: readonly Point[] | null
  area: Size
}

// 物を描いた所 place を囲む Revealable（outer の内側だけ）と、鳥レンジを持つ画面区画（内から外の順。両方を名乗る要素は 1 つ）
function scrollsAround(place: Place, outer: Element): Element[] {
  const around = revealablesAround(place.el, outer)
  if (!place.regions) return around
  return [...new Set([...around, ...place.regions.keys()])].sort((a, b) => (a.contains(b) ? 1 : -1))
}

// 立てる先 anchor が鳥レンジなら、その四角が見えるように、囲む Revealable と画面区画を内から外の順にスクロールする（Revealable は物を id で探すので、id の無い四角は送れない）
export function scrollToRange(anchors: Anchors, anchor: StandOn, outer: Element): void {
  if (isPaper(anchor) || !isRangeAnchor(anchor)) return
  const place = rangePlaceOf(anchors, anchor)
  if (!place) return
  for (const el of scrollsAround(place, outer)) {
    const box = rangePlaceOf(anchors, anchor)?.rects?.[0]
    if (!box) return
    const seen = el.getBoundingClientRect()
    el.scrollBy({
      left: overshoot(box.left, box.width, seen.left, seen.width),
      top: overshoot(box.top, box.height, seen.top, seen.height),
      behavior: "instant",
    })
  }
}
// 長さ size の区間 at を、長さ room の区間 from に収めるのに送る長さ（収まらなければ頭をそろえる）
const overshoot = (at: number, size: number, from: number, room: number): number =>
  at < from || size > room ? at - from : Math.max(0, at + size - (from + room))

// 物を描いた所 places（描かれていない物は undefined）の箱をまとめて囲む四角（layer の左上から。どれも無ければ null）。
// outer を渡せば、囲む要素を囲む Revealable（outer の内側だけ。中の物の見え方を自分で変える物）と、鳥レンジを持つ画面区画の四角を重ねて、物ごとの見える所をまとめた物も測る
// （どの物も、広さを無くして畳んだ並びの中なら null）
// 見えるように送れる物だけを数え、ほかのはみ出しの切りは見ない（切りを全部重ねた見える所は、seen-box の seenBoxIn が答える）
export function measureIn(
  layer: Element,
  places: readonly (Place | undefined)[],
  outer?: Element,
  shape?: Element,
): Measured | null {
  // 描かれていない物（display: none の中など）には立てない（四角が 0 になり、窓の左上に立ってしまう）
  const found = places.filter(
    (p): p is Place =>
      p !== undefined && ((p.rects?.length ?? 0) > 0 || p.boxes.some(b => b.getClientRects().length > 0)),
  )
  if (found.length === 0) return null
  const base = layer.getBoundingClientRect()
  const local = (r: ScreenRect): Rect => ({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height })
  const rect = unionRect(found.flatMap(p => [...p.boxes.map(b => local(screenRect(b))), ...(p.rects ?? []).map(local)]))
  const path = shape ? shapePath(shape, base) : null
  const area = { w: layer.clientWidth, h: layer.clientHeight }
  if (!outer) return { rect, clip: null, path, area }
  const through = found.map(p => {
    const [first, ...rest] = scrollsAround(p, outer).map(at => local(p.regions?.get(at) ?? at.getBoundingClientRect()))
    return first ? seenThrough([first, ...rest]) : null
  })
  if (through.every(c => c === "closed")) return null
  const clips = through.filter((c): c is SeenThrough => c !== null && c !== "closed")
  if (clips.length < through.filter(c => c !== "closed").length) return { rect, clip: null, path, area }
  const lost = clips.flatMap(c => c.lost ?? [])
  return {
    rect,
    clip: { seen: unionRect(clips.map(c => c.seen)), lost: lost.length === clips.length ? unionRect(lost) : null },
    path,
    area,
  }
}

// 形の要素（SVG の polyline）の点を、画面の位置にして layer の左上から測った点の並び（点が 2 つに満たなければ null）
function shapePath(shape: Element, base: DOMRect): readonly Point[] | null {
  if (!(shape instanceof SVGPolylineElement)) return null
  const matrix = shape.getScreenCTM()
  if (!matrix || shape.points.numberOfItems < 2) return null
  const out: Point[] = []
  for (let i = 0; i < shape.points.numberOfItems; i++) {
    const p = shape.points.getItem(i).matrixTransform(matrix)
    out.push({ x: p.x - base.left, y: p.y - base.top })
  }
  return out
}
