// アンカーとスタンド: ビューは、id を持つ物（アイテム・リストの行・節・ディレクトリの行など）を描く要素に、その id のアンカーを付ける（useAnchorRef）。
// スタンド（Stand）は、アンカーの id を指して、その物のそばに立つ。スタンドはスタンドのレイヤー（スロット book-layers）に描かれ、
// 倍率では大きさを変えない。パン・倍率・リストのスクロールで物が動けば、付いて動く。
// 置ける範囲（スタンドのレイヤー）に入らなければ、反対の側へ回すか（StandAt の turn が none なら回さず）、範囲の中へ寄せる。edgePinned のスタンドは、アンカーの上の辺が見える所（範囲と、アンカーを囲む
// Revealable（リストの行の並びなど）の重なり）の外に出たら（StandAt の minRoom より、いつもの立ち位置から範囲の端までが狭いときも）寄せずに付いて行き、中の物は useStandAway で、縁に寄せる点と、その物を見せる
// （囲む物の中のスクロールと、紙をずらしてアンカーを真ん中へ）関数を受け取る。
// 線のように形を持つ物は、形の要素（SVG の polyline）を useAnchorShapeRef で同じ id に知らせる。スタンドの中の物は useStandShape で、形の点（スタンドの左上から）を受け取る。
// スパン（ページのフィールドの字の所）に結び付く物のためには、ビューが字を描く要素を字のアンカーとして知らせる（useAnchorTextRef。描いた字と、その字の位置のスパン ⇔ Range の引き方）。
// 描いた字は、ページの今の字と違うことがある（読み直しを待つ間・書いている途中など）。位置はここで、今の字と描いた字の違いで写して照らす（選んだ字が今の字に無ければ、選べない）。
// 字のアンカーは 1 つのフィールドにいくつもあってよく、立て方を名乗る: いつも立てる（always）か、乗せている間だけ立てる（hover）。スタンドは always の字のアンカーに立て、無ければ hover の字のアンカーに立てる。
// スタンドは、スパンを指せばその字の Range のそばに立つ。字のアンカーの中は、鳥の道具で字を選べる（BirdToolLayer）。
// 字を iframe の中に描くビューは、iframe の要素を字のアンカーにし、Range は iframe の文書の物を返す（位置は utils/iframes.tsx の screenRect で、いちばん外の窓の位置にして測る）。
// アンカーの表（id → 要素、フィールド → 字のアンカー）は開いた所（ステージか、道具を使うスクリーン）ごとに 1 つで、ステージのビューか、スクリーンを描く所が渡す。
// ブックのデータにも画面の状態にも入れず、描いている間だけ持つ。スクリーンでは、物を見せるのは中のスクロールで（紙をずらさない）、見せてと頼む口は無い

import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { createPortal } from "react-dom"
import {
  type Anchor,
  type BirdRange,
  isIdAnchor,
  isRangeAnchor,
  isSpanAnchor,
  NO_CONTENT,
  textField,
} from "../../../core/annotation"
import type { BookOn } from "../../../core/book-annotation"
import type { Point, Rect, Size } from "../../../core/geom"
import type { AnnotatedRecord } from "../../../core/record-annotation"
import { NO_PAGE, NO_STAGE } from "../../../core/stage"
import { GONE, type TextSpan } from "../../../core/text-span"
import type { OpenedPlace } from "../../../store/dialogs"
import { useActions, usePage, useStage, useStagePan } from "../../../ui/view-hooks"
import { aboutKey, type ScreenAbout } from "../screen-record"
import { anchorKey } from "../utils/anchors"
import { FLOATING_ATTR } from "../utils/floating"
import { useHighlightRanges } from "../utils/highlight-ranges"
import { closestOut, type ScreenRect, screenRect } from "../utils/iframes"
import { KEEP_INSIDE } from "../utils/keep-inside"
import { stageElement } from "../utils/stage-element"
import { useOpenedPages } from "../utils/useOpenedPages"
import { ZOOM_MS } from "../utils/useZoomMotion"
import { useFrameShown } from "../window/maximize"
import { type AnchorText, type HeldText, heldText, NO_CARET, NO_SPAN } from "./anchor-text"
import styles from "./anchors.module.css"
import {
  type BirdContent,
  boxOfRange,
  chainNamed,
  chainUp,
  holds,
  innermost,
  type RangePlace,
  type RegionMeasure,
  rangeOfBox,
  type ScreenBox,
  type ScreenNamed,
  sameContent,
} from "./bird-range"
import { glidePan } from "./glide-pan"
import { inStandLayer } from "./layer"
import { useClearRevealRequest, useRevealRequest } from "./reveal-request"
import { revealAround, revealablesAround, useRevealable } from "./revealable"
import { seenBoxIn } from "./seen-box"
import {
  intersectRect,
  pointInto,
  revealShift,
  roomBeside,
  STAND_MARGIN,
  type StandAlign,
  type StandPlace,
  type StandSide,
  type StandTurn,
  standAt,
  standBeside,
  topEdgeOut,
  unionRect,
} from "./stand-place"

// 字のアンカーを知らせた要素は、そのフィールドを属性に持つ（選んだ字から、字のアンカーを探すため）
const TEXT_ANCHOR_ATTR = "data-anchor-text"

// スタンドと枠を立てる先: アンカーの物か、開いているページの紙 PAPER（行き先がページそのものの郵便の鳥と枠など）。
// 紙はアンカーではない（押した物・四角で囲んだ物としては拾わず、アノテーションも付かない）
export const PAPER = { paper: true } as const
export type StandOn = Anchor | typeof PAPER
const isPaper = (on: StandOn): on is typeof PAPER => on === PAPER
const onKey = (on: StandOn): string => (isPaper(on) ? "paper" : anchorKey(on))

// ステージのアンカーの表: id → 要素、フィールド → 字のアンカーの並び、紙の要素（PAPER）と、変わったときに知らせる先
export interface Anchors {
  addText(field: string, held: HeldText): () => void // 外す関数を返す
  texts(field: string): readonly HeldText[]
  ref(id: string, owner?: AnchorOwner, how?: AnchorHow): AnchorRef // id のアンカーを付ける ref（id・持ち主・付け方ごとに同じ関数なので、付け直しで描き直さない）
  shapeRef(id: string): (el: Element | null) => void // id のアンカーの形の要素を付ける ref
  element(id: string): Element | undefined
  record(id: string): AnnotatedRecord | undefined // id のアンカーを付けたときに名指したレコード（無いか、ブックを名指したなら undefined）
  book(id: string): string | undefined // id のアンカーを付けたときに名指したブックかブックの外のバインダ（無いか、レコードを名指したなら undefined）
  records(): readonly AnnotatedRecord[] // アンカーが名指しているレコード（同じ物は 1 つ）
  books(): readonly string[] // アンカーが名指しているブック・ブックの外のバインダ（同じ物は 1 つ）
  shape(id: string): Element | undefined
  paperRef(el: Element | null): void // 紙の面の要素を付ける ref
  paper(): Element | undefined
  regionRef(name: string, about?: ScreenAbout): RegionRef // 画面区画を名乗る ref（about は画面を名乗る一番外の区画だけ。名前と about ごとに同じ関数）
  regions(): readonly HeldRegion[] // 描いている画面区画
  setContent(name: string, about: ScreenAbout, content: BirdContent): void // 画面を名乗る区画が見せている鳥レンジ表示対象を差し替える（ref は替えない）
  subscribe(listener: () => void): () => void
  snapshot(): number // 変わるたびに増える数
}

// アンカーを付ける ref: 付けた要素ごとに、外す関数を返す（同じ鍵の要素がいくつ在っても、外した物だけを外す）
export type AnchorRef = (el: Element | null) => (() => void) | undefined

// アンカーを付けた物の持ち主: レコード（伝言などはレコードに付く）か、ブックかブックの外のバインダ（伝言などはそれに付く）。無ければページの物
export type AnchorOwner = AnnotatedRecord | BookOn
const isBookOwner = (owner: AnchorOwner): owner is BookOn => "book" in owner
const ownerKey = (owner: AnchorOwner | undefined): string =>
  owner === undefined ? "" : isBookOwner(owner) ? `book\n${owner.book}` : `${owner.subject}\n${owner.id}`

// 画面区画を名乗る ref（外すときは返した関数で）
export type RegionRef = (el: Element | null) => (() => void) | undefined
const NO_REGION_REF: RegionRef = () => undefined

// 描いている画面区画: 名前と要素と、画面を名乗る区画なら、その画面と今見せている鳥レンジ表示対象
export interface HeldRegion {
  name: string
  el: Element
  screen?: ScreenNamed
}

export function newAnchors(): Anchors {
  const regions = new Map<Element, { name: string; el: Element; about?: ScreenAbout; key: string }>()
  const contents = new Map<string, BirdContent>()
  const regionRefs = new Map<string, RegionRef>()
  const elements = new Map<string, Element[]>()
  const owners = new Map<string, AnchorOwner>()
  const fallbacks = new Map<string, Element[]>() // 代わりのアンカー（AnchorHow の rank が FALLBACK）の要素
  const shapes = new Map<string, Element>()
  const refs = new Map<string, AnchorRef>()
  const shapeRefs = new Map<string, (el: Element | null) => void>()
  const texts = new Map<string, readonly HeldText[]>()
  let paper: Element | undefined
  const listeners = new Set<() => void>()
  let version = 0
  const changed = () => {
    version++
    for (const l of listeners) l()
  }
  return {
    addText: (field, held) => {
      texts.set(field, [...(texts.get(field) ?? []), held])
      held.el.setAttribute(TEXT_ANCHOR_ATTR, field)
      changed()
      return () => {
        texts.set(
          field,
          (texts.get(field) ?? []).filter(h => h !== held),
        )
        if (!(texts.get(field) ?? []).some(h => h.el === held.el)) held.el.removeAttribute(TEXT_ANCHOR_ATTR)
        changed()
      }
    },
    texts: field => texts.get(field) ?? [],
    ref: (id, owner, how) => {
      const key = `${id}\n${ownerKey(owner)}\n${how?.inBox ?? ""}\n${how?.rank ?? ""}`
      let r = refs.get(key)
      if (!r) {
        // 同じ鍵で描いている要素（同じ物の行が 2 つ在るときなど）。外すのは要素ごと
        const held = new Set<Element>()
        const table = how?.rank === FALLBACK ? fallbacks : elements
        const leave = (el: Element) => {
          held.delete(el)
          // 外した要素（描いたまま隠した中身の物など）は、押した物や四角で囲んだ物としても拾わない
          el.removeAttribute(ANCHOR_ATTR)
          el.removeAttribute(NOT_IN_BOX_ATTR)
          const rest = (table.get(id) ?? []).filter(e => e !== el)
          if (rest.length > 0) table.set(id, rest)
          else table.delete(id)
          if (!elements.has(id) && !fallbacks.has(id)) owners.delete(id)
          changed()
        }
        r = el => {
          if (!el) {
            for (const e of [...held]) leave(e)
            return
          }
          held.add(el)
          table.set(id, [...(table.get(id) ?? []).filter(e => e !== el), el])
          el.setAttribute(ANCHOR_ATTR, id)
          if (how?.inBox === NOT_IN_BOX) el.setAttribute(NOT_IN_BOX_ATTR, "")
          if (owner) owners.set(id, owner)
          changed()
          return () => leave(el)
        }
        refs.set(key, r)
      }
      return r
    },
    shapeRef: id => {
      let r = shapeRefs.get(id)
      if (!r) {
        r = el => {
          if (el) shapes.set(id, el)
          else shapes.delete(id)
          changed()
        }
        shapeRefs.set(id, r)
      }
      return r
    },
    element: id => elements.get(id)?.[0] ?? fallbacks.get(id)?.[0],
    record: id => {
      const owner = owners.get(id)
      return owner && !isBookOwner(owner) ? owner : undefined
    },
    book: id => {
      const owner = owners.get(id)
      return owner && isBookOwner(owner) ? owner.book : undefined
    },
    records: () => {
      const seen = new Map<string, AnnotatedRecord>()
      for (const r of owners.values()) if (!isBookOwner(r)) seen.set(`${r.subject}\n${r.id}`, r)
      return [...seen.values()]
    },
    books: () => [...new Set([...owners.values()].flatMap(o => (isBookOwner(o) ? [o.book] : [])))],
    shape: id => shapes.get(id),
    paperRef: el => {
      paper = el ?? undefined
      changed()
    },
    paper: () => paper,
    regionRef: (name, about) => {
      const key = `${name}\n${about ? aboutKey(about) : ""}`
      let r = regionRefs.get(key)
      if (!r) {
        // 同じ ref を 2 つの要素に付けても（スクリーンとダイアログの中に同じビューを描くなど）、要素ごとに名乗り、要素ごとに外す
        r = el => {
          if (!el) return undefined
          el.setAttribute(REGION_ATTR, name)
          regions.set(el, { name, el, key, ...(about ? { about } : {}) })
          changed()
          return () => {
            el.removeAttribute(REGION_ATTR)
            regions.delete(el)
            changed()
          }
        }
        regionRefs.set(key, r)
      }
      return r
    },
    regions: () =>
      [...regions.values()].map(({ name, el, about, key }) =>
        about ? { name, el, screen: { about, content: contents.get(key) ?? NO_CONTENT } } : { name, el },
      ),
    setContent: (name, about, content) => {
      const key = `${name}\n${aboutKey(about)}`
      const now = contents.get(key)
      if (now !== undefined && sameContent(now, content)) return
      contents.set(key, content)
      changed()
    },
    subscribe: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    snapshot: () => version,
  }
}

// アンカーを付けた要素は、その id を属性に持つ（押された要素から、アンカーの付いた物を探すため）
const ANCHOR_ATTR = "data-anchor"
// 画面区画を名乗った要素は、その名前を属性に持つ（囲んだ四角を含む区画を探すため）
const REGION_ATTR = "data-screen-region"
// 四角で囲んでも拾わないアンカーの要素の印
const NOT_IN_BOX_ATTR = "data-anchor-not-in-box"

// アンカーの付け方: inBox が NOT_IN_BOX なら、鳥の道具で四角で囲んでも拾わない（押して 1 つずつ付ける）。
// rank が FALLBACK なら代わりのアンカー: 押せば付くが、伝言などをそばに出すのは、同じ id のほかのアンカーが無いときだけ（書庫のツリーの行など）
export const NOT_IN_BOX = "not-in-box"
export const FALLBACK = "fallback"
export interface AnchorHow {
  inBox?: typeof NOT_IN_BOX
  rank?: typeof FALLBACK
}
// 代わりのアンカーの付け方
export const AS_FALLBACK: AnchorHow = { rank: FALLBACK }

// 要素 el そのものにアンカーが付いているか
export const isAnchored = (el: Element | null | undefined): boolean => el?.hasAttribute(ANCHOR_ATTR) === true

// 要素 el か、その外側で一番近い、アンカーの付いた物の id（無ければ undefined）
export function anchorOf(el: Element | null): string | undefined {
  return el?.closest(`[${ANCHOR_ATTR}]`)?.getAttribute(ANCHOR_ATTR) ?? undefined
}

export type { ScreenBox }

// 見えている所 b を 1px 広げた物（見えている所と物の縁が同じ所で、丸めの差で外れないため）
const grown = (b: ScreenBox): ScreenBox => ({
  left: b.left - 1,
  top: b.top - 1,
  right: b.right + 1,
  bottom: b.bottom + 1,
})

// ステージのビュー view の中で、四角 box に全部入った、アンカーの付いた物の id（入れ子なら一番外の物だけ）。
// 隠れた物（物を囲むはみ出しを切る要素・Revealable（中のスクロールなど）の外にかかる物と、inert の中の物）は入らない。
// スタンドのレイヤーの中と、四角で拾わない物（NOT_IN_BOX）は除く
export function anchorsInBox(view: Element, box: ScreenBox): string[] {
  const within = (r: { left: number; top: number; right: number; bottom: number }, b: ScreenBox) =>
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
  return [...new Set(outer.map(el => el.getAttribute(ANCHOR_ATTR) ?? "").filter(id => id !== ""))]
}

// ステージのビュー view の中で、四角 box を丸ごと含む、アンカーの付いた物のうち一番内側の物の id（無ければ undefined。押したときの anchorOf の四角版）。
// スタンドのレイヤーの中と、四角がその物の隠れた所（はみ出しを切る要素・Revealable の外）にかかる物と、inert の中の物は除く。
// 四角で拾わない物（NOT_IN_BOX）も、含む物としては拾う（その物の中だけを囲んだのだから）
export function anchorAroundBox(view: Element, box: ScreenBox): string | undefined {
  const covers = (r: ScreenBox) =>
    r.left <= box.left && r.right >= box.right && r.top <= box.top && r.bottom >= box.bottom
  const around = [...view.querySelectorAll(`[${ANCHOR_ATTR}]`)].filter(el => {
    if (inStandLayer(el) || !covers(el.getBoundingClientRect())) return false
    const seen = seenBoxIn(el, view)
    return seen !== null && covers(grown(seen))
  })
  const inner = around.find(el => !around.some(other => other !== el && el.contains(other)))
  return inner?.getAttribute(ANCHOR_ATTR) ?? undefined
}

// ステージ stage の表示領域（ステージのビューの要素）と、その中で id のアンカーが付いた要素（どちらか無ければ null。
// アンカーの表はステージの中にあるので、ステージの外の物は、付けた属性で探す）
export function anchorElementIn(stage: string, id: string): { view: Element; el: Element } | null {
  const view = stageElement(stage)
  const el = view?.querySelector(`[${ANCHOR_ATTR}="${CSS.escape(id)}"]`)
  return view && el ? { view, el } : null
}

// アンカーの物を描いた所: 囲む要素（Revealable を探す・大きさを見張る）と、測る箱（物の要素か、スパンの字の Range）
interface Place {
  el: Element
  boxes: readonly (Element | Range)[]
  rects?: readonly ScreenRect[] // 要素や字でない所（鳥レンジ）の、測った画面の四角
  seen?: readonly ScreenRect[] // 鳥レンジを持つ画面区画の並びの、見えている中の箱（Revealable と同じく、見える所を切る）
  hover: boolean // 乗せている間だけ立てる字のアンカーの上か
}

// アンカーの表 anchors の、立てる先 anchor（アンカーの物か紙）を描いた所（描いていなければ undefined）
function placeOf(anchors: Anchors, anchor: StandOn): Place | undefined {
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
    h => view.contains(h.el) && !inStandLayer(h.el) && holds(measureRegion(h.el, h.name), box),
  )
  const inner = innermost(holding)
  const up = inner && chainUp(inner)
  if (!up) return undefined
  const range = rangeOfBox(
    box,
    up.chain.map(c => measureRegion(c.el, c.name)),
  )
  return range && range.regions.length === up.chain.length ? { screen: up.screen, range } : undefined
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
        seen: measured.map(m => ({ left: m.left, top: m.top, width: m.width, height: m.height })),
        hover: false,
      }
    : undefined
}

// 字のアンカー held の上の、今の字の位置のスパン span の字を描いた所（描いた字に無ければ空）
function rangesIn(held: HeldText, span: TextSpan): readonly Range[] {
  const drawn = held.toDrawn(span)
  return drawn === GONE ? [] : held.rangesOf(drawn)
}

interface StandContext {
  place: OpenedPlace
  frame: RefObject<HTMLElement | null> | undefined // ダイアログの枠が包むなら、その表示領域の要素
  anchors: Anchors
  layer: HTMLDivElement | null
  setLayer: (el: HTMLDivElement | null) => void
}
const Context = createContext<StandContext | null>(null)

// ステージのビューが開いたブックのレイヤーを、スクリーンを描く所が道具を使うスクリーンとそのレイヤーを、ダイアログの枠がダイアログの中身とそのレイヤーを包む
// （place は開いた所。ダイアログの枠は、自分の表示領域の要素 frame も渡す）
export function AnchorsProvider({
  place,
  frame,
  children,
}: {
  place: OpenedPlace
  frame?: RefObject<HTMLElement | null>
  children: ReactNode
}) {
  const anchors = useMemo(newAnchors, [])
  const [layer, setLayer] = useState<HTMLDivElement | null>(null)
  const { stage, screen } = place
  const value = useMemo(
    () => ({ place: { stage, screen }, frame, anchors, layer, setLayer }),
    [stage, screen, frame, anchors, layer],
  )
  return (
    <Context.Provider value={value}>
      {children}
      {stage !== NO_STAGE && frame === undefined && <RevealRequested ctx={value} />}
    </Context.Provider>
  )
}

// アンカーの表の開いた所（アンカーの表の外なら null）
export function useAnchorsPlace(): OpenedPlace | null {
  return useContext(Context)?.place ?? null
}

// 開いた所の表示領域の要素（ダイアログならその枠の要素、ステージならステージのビューの要素、スクリーンならスタンドのレイヤーを置いた箱。無ければ null）
function viewOf(ctx: StandContext): Element | null {
  if (ctx.frame) return ctx.frame.current
  if (ctx.place.stage !== NO_STAGE) return stageElement(ctx.place.stage)
  return ctx.layer instanceof HTMLElement ? ctx.layer.offsetParent : null
}

// 物を描く所がアンカーを知らせる先のアンカーの表（表の外と、枠が描いたまま隠している中身の中では undefined で、知らせない。
// 隠した中身の物も大きさを持ったまま後ろに描かれているので、知らせるとスタンドが見えている中身の上に立つ。
// 隠れていた中身が見えるようになれば ref が替わって知らせ、隠れれば ref が替わって外す）
function useDrawnAnchors(): Anchors | undefined {
  const anchors = useContext(Context)?.anchors
  return useFrameShown() ? anchors : undefined
}

// 行の並びのような、アンカーを付けた物をスクロールで見せる要素に付ける ref。その要素を Revealable として名乗り、
// 頼まれた id のアンカーの物を、その要素のスクロールで見える所へ動かす（中の物のスタンドは、見える所の外では隠れ、四角で囲んでも拾わない）。
// region を渡すと、その要素は region の名前の画面区画も名乗る（鳥の道具で囲んだ所が中身と一緒にスクロールする。名前は kit.name で頭を付け、版をまたいで変えない）
export function useAnchorsScroll(region?: string): (el: Element | null) => (() => void) | undefined {
  const box = useRef<Element | null>(null)
  const anchors = useDrawnAnchors()
  const regionRef = region !== undefined ? anchors?.regionRef(region) : undefined
  const revealable = useRevealable({
    reveal: id =>
      box.current
        ?.querySelector(`[${ANCHOR_ATTR}="${CSS.escape(id)}"]`)
        ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
  })
  return useCallback(
    (el: Element | null) => {
      box.current = el
      revealable(el)
      if (!el || !regionRef) return undefined
      // 外す関数を返すと、外すときに null で呼ばれないので、ここで外す
      const leave = regionRef(el)
      return () => {
        leave?.()
        box.current = null
        revealable(null)
      }
    },
    [revealable, regionRef],
  )
}

// id のアンカーを付ける ref を返す関数（アンカーの表の外と、枠が描いたまま隠している中身の中では何もしない）。owner にレコードを渡すと、その物はそのレコードの物（伝言などはレコードに付く。
// id はそのレコードの種類の対象の定義が、アノテーションを付けられる物として答える id）。ブック（{ book }）を渡すと、その物はそのブックかブックの外のバインダそれ自身（id はその id）。
// 渡さなければ、ページの物。how は付け方（AnchorHow）
const NO_REF: AnchorRef = () => undefined
export function useAnchorRef(): (id: string, owner?: AnchorOwner, how?: AnchorHow) => AnchorRef {
  const anchors = useDrawnAnchors()
  return useCallback(
    (id: string, owner?: AnchorOwner, how?: AnchorHow) => (anchors ? anchors.ref(id, owner, how) : NO_REF),
    [anchors],
  )
}

// id のアンカーの形の要素（SVG の polyline）を付ける ref を返す関数。要素の点が、その物の形（アンカーを 1 つだけ指すスタンドが useStandShape で受け取る）
// 描いている所のアンカーを付けたときに名指したレコードを引く関数（アンカーが無いか、レコードを名指していなければ undefined）
export function useAnchorRecordOf(): (id: string) => AnnotatedRecord | undefined {
  const anchors = useContext(Context)?.anchors
  return useCallback((id: string) => anchors?.record(id), [anchors])
}

// 描いている所のアンカーを付けたときに名指したブックかブックの外のバインダを引く関数（アンカーが無いか、ブックを名指していなければ undefined）
export function useAnchorBookOf(): (id: string) => string | undefined {
  const anchors = useContext(Context)?.anchors
  return useCallback((id: string) => anchors?.book(id), [anchors])
}

// 描いている所のアンカーが名指しているブック・ブックの外のバインダ（同じ物は 1 つ。アンカーが変わると描き直す）
export function useAnchoredBooks(): readonly string[] {
  const anchors = useContext(Context)?.anchors
  const version = useSyncExternalStore(anchors?.subscribe ?? noSubscribe, anchors?.snapshot ?? zero)
  const key = useMemo(() => (version >= 0 && anchors ? [...anchors.books()].sort().join("\n") : ""), [anchors, version])
  return useMemo(() => (key === "" ? [] : key.split("\n")), [key])
}

// 描いている所のアンカーが名指しているレコード（同じ物は 1 つ。アンカーが変わると描き直す）
export function useAnchoredRecords(): readonly AnnotatedRecord[] {
  const anchors = useContext(Context)?.anchors
  const version = useSyncExternalStore(anchors?.subscribe ?? noSubscribe, anchors?.snapshot ?? zero)
  const key = useMemo(
    () =>
      version >= 0 && anchors
        ? anchors
            .records()
            .map(r => `${r.subject}\n${r.id}`)
            .sort()
            .join("\t")
        : "",
    [anchors, version],
  )
  return useMemo(
    () =>
      key === ""
        ? []
        : key.split("\t").map(k => {
            const [subject = "", id = ""] = k.split("\n")
            return { subject, id }
          }),
    [key],
  )
}

export function useAnchorShapeRef(): (id: string) => (el: Element | null) => void {
  const anchors = useDrawnAnchors()
  return useCallback((id: string) => (anchors ? anchors.shapeRef(id) : NO_REF), [anchors])
}

// 画面区画を名乗る ref（name は kit.name で頭を付けた名前。データに残るので版をまたいで変えない。アンカーの表の外と、枠が隠している中身の中では何もしない）。
// 囲んだ四角は、四角を丸ごと含む一番内の区画の中身に対する割合で持つので、スクロールする中身の箱に付ける
export function useScreenRegionRef(name: string): RegionRef {
  return useDrawnAnchors()?.regionRef(name) ?? NO_REGION_REF
}
// 画面を名乗る一番外の画面区画の ref（about はスクリーンかダイアログの定義）。区画の名前はデータに残り AI にも見えるので、版をまたいで変えない。
// 名前の決まり: スクリーンやダイアログの枠が名乗るなら、渡さずに about から作る（screen:<id>・dialog:<id>）。ほかのスクリーンの中にも描くビュー（書庫・郵便箱）は、
// kit.name で頭を付けたビューの名前を渡し、どこに描いても同じ名前と about で名乗る（枠と同じ名前にすると、道具を使うスクリーンの中で同じ名前の区画が入れ子になり、囲んだ所を描けない）。
// 囲んだ所は、四角を含む一番内の、画面を名乗る区画までで持つ
// content は、その画面が今見せている鳥レンジ表示対象（変わっても ref は替えず、区画の持つ値だけを差し替える）
export function useScreenRootRegionRef(
  about: ScreenAbout,
  { name = aboutKey(about), content = NO_CONTENT }: { name?: string; content?: BirdContent } = {},
): RegionRef {
  const anchors = useDrawnAnchors()
  const contentKey = typeof content === "string" ? content : `${content.kind}\n${content.id}\n${content.page ?? ""}`
  // biome-ignore lint/correctness/useExhaustiveDependencies: 鳥レンジ表示対象は値（contentKey）で比べる
  useLayoutEffect(() => anchors?.setContent(name, about, content), [anchors, name, about.kind, about.id, contentKey])
  return anchors?.regionRef(name, about) ?? NO_REGION_REF
}
// 描いている所の画面区画（区画が変わると描き直す）
export function useHeldRegions(): readonly HeldRegion[] {
  const anchors = useContext(Context)?.anchors
  const version = useSyncExternalStore(anchors?.subscribe ?? noSubscribe, anchors?.snapshot ?? zero)
  return useMemo(() => (version >= 0 && anchors ? anchors.regions() : []), [anchors, version])
}

// 紙の面の要素を付ける ref（スタンドと枠を PAPER に立てる。アンカーの表の外では何もしない）
export function usePaperRef(): (el: Element | null) => void {
  return useDrawnAnchors()?.paperRef ?? NO_REF
}

// 描いているページのフィールド field の字を描くビューが、字のアンカー drawn を知らせる。返した ref を字を描く要素に付ける
// （描いている間。drawn かページの字が替われば知らせ直し、スタンドは測り直す）
export function useAnchorTextRef(field: string, drawn: AnchorText): (el: Element | null) => void {
  const anchors = useDrawnAnchors()
  const page = usePage()
  const now = page === NO_PAGE ? drawn.text : textField(page, field)
  const [el, setEl] = useState<Element | null>(null)
  useLayoutEffect(() => {
    if (!anchors || !el) return
    return anchors.addText(field, heldText(el, drawn, now))
  }, [anchors, field, el, drawn, now])
  return setEl
}

// 選んだ字の Range を、スパンにする関数（字のアンカーの中の字でなければ null）
export function useSpanOfRange(): (range: Range) => TextSpan | null {
  const anchors = useContext(Context)?.anchors
  return useCallback(
    (range: Range) => {
      const el = closestOut(range.commonAncestorContainer, `[${TEXT_ANCHOR_ATTR}]`)
      const field = el?.getAttribute(TEXT_ANCHOR_ATTR)
      const held = field ? anchors?.texts(field).find(h => h.el === el) : undefined
      const drawn = held ? held.spanOf(range) : NO_SPAN
      const span = held && drawn !== NO_SPAN ? held.toNow(drawn) : GONE
      return span === GONE ? null : span
    },
    [anchors],
  )
}

// 要素 el が、字のアンカーの中か（字のアンカーが枠なら、枠の文書の中も）
export const inAnchorText = (el: Element): boolean => closestOut(el, `[${TEXT_ANCHOR_ATTR}]`) !== null

// スタンドのレイヤー（ウィジェット stand-layer）: スタンドを描く所。ポインタは、中のスタンドだけが受ける
export function StandLayer() {
  const setLayer = useContext(Context)?.setLayer
  return <div ref={setLayer} className={styles.layer} data-stand-layer />
}

// 立てる先 anchor（アンカーの物か紙）に重ねる枠（スタンドのレイヤーに描き、ポインタは通す）。物が動けば付いて動く。見た目は className が決める。描かれていなければ出さない
export function AnchorFrame({ anchor, className }: { anchor: StandOn; className: string | undefined }) {
  const ctx = useContext(Context)
  const anchors = useAnchorList(anchor)
  const measured = useAnchorRect(ctx, anchors, false)
  if (!ctx?.layer || !measured) return null
  const { rect } = measured
  return createPortal(
    <div
      className={className}
      style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }}
      data-anchor-frame
    />,
    ctx.layer,
  )
}

// スタンドが指す物のうち、id のアンカーの物すべてに重ねる、指す物を示す枠（スパンは字の塗りで示すので、枠は付けない）
export function AnchorFocus({ anchors }: { anchors: readonly Anchor[] }) {
  return (
    <>
      {anchors.filter(isIdAnchor).map(id => (
        <AnchorFrame key={id} anchor={id} className={styles.focus} />
      ))}
    </>
  )
}

// edgePinned のスタンドのアンカーの上の辺が、見える所の外に出ている間に、中の物が受け取る物
export interface StandAway {
  // スタンドの中の点 p（スタンドの左上から）を、アンカーを囲む Revealable の端から、続けて置ける範囲の端から、pad（既定はスタンドと端のすき間）の
  // 内側に寄せた点（スタンドの左上から）。囲む物が範囲の中にあればその物の縁に、外に出ていれば範囲の縁に来る
  pin(p: Point, pad?: number): Point
  // アンカーを見せる: 物を囲む Revealable に頼んでから、紙をずらしてアンカーを表示領域の真ん中へ動かす（倍率は変えない。紙の端で、ずらせる所まで）
  show(): void
  // 見せたあと、スタンドに戻るか（stand）、真ん中へ動かしても StandAt の minRoom の余地が無く、縁に寄せたままか（pointer。物が範囲より広いとき）
  afterShow: "stand" | "pointer"
}
// アンカーの上の辺が見える所の外に出ていない（か、edgePinned のスタンドの中でない）ときの値（useStandAway）
export const NOT_AWAY = "none"
const AwayContext = createContext<StandAway | typeof NOT_AWAY>(NOT_AWAY)

// スタンドを置いた所から見たアンカーの四角（スタンドの左上から）と、スタンドの大きさと、side のいつもの立ち位置から置ける範囲の端までの余地 room（roomBeside）。
// 中の物が、アンカーの方を指したり（吹き出しの尾など）、幅を合わせたりするのに使う（測り終えるまで null）
export interface StandFacing {
  anchor: Rect
  size: Size
  room: number
}
const FacingContext = createContext<StandFacing | null>(null)
export const useStandFacing = (): StandFacing | null => useContext(FacingContext)

// スタンドが指すアンカーが 1 つで、形の要素を知らせてあれば、その形の点（スタンドの左上から。線の両端と折れ目の並び）。無ければ null
const ShapeContext = createContext<readonly Point[] | null>(null)
export const useStandShape = (): readonly Point[] | null => useContext(ShapeContext)

// スタンドの中で、アンカーの上の辺が見える所の外に出ていれば StandAway（edgePinned でないか、外に出ていなければ NOT_AWAY）
export const useStandAway = (): StandAway | typeof NOT_AWAY => useContext(AwayContext)

// アンカー anchor（いくつも指せば、まとめた範囲）の side に立つスタンド。アンカーが描かれていなければ出さない。
// span なら、幅をアンカーの幅（画面の上の幅）にそろえる。edgePinned なら、アンカーの上の辺が見える所の外に出たとき、範囲の中へ寄せずに付いて行く。
// プラグイン API の Stand は角（corner）に立てられない（角はコーナーステータスで出す）。角に立てるのは base の角のスタンドだけで、StandAt を使う。
// StandAt の minRoom は、side のいつもの立ち位置から範囲の端までの余地（roomBeside）がそれより狭ければ、上の辺が外に出たのと同じにする（edgePinned のときだけ。範囲の端に押されて縮める吹き出しが、縮めきれないとき）。
// ただしステージの外（スクリーン）では、物をずらして見せられないので、外に出たのと同じにせず、縮めさせずに（room を範囲の幅にする）範囲の中へ寄せる（立ち位置の起点を範囲の端からずらす）。
// StandAt の turn は、side に入らないときに反対の側へ回すか（opposite）、回さずに範囲の端で止めるか（none）。
// StandAt の through は、スタンドの箱そのものはポインタを受けず（下の物に届く）、中の物が自分で受けるとき（物の上の辺を歩く鳥など）に付ける。
// atElement は、立つ位置を測る要素（アンカーの物の一部を、別の要素で描いているとき。その場で書く入力Form など）。スタンドはアンカーに付いたまま（アンカーが描かれていなければ出さない）、
// 位置だけその要素のそばにする（描かれていなければアンカーのそば）
export const Stand: (props: StandProps & { side?: StandSide; through?: boolean }) => ReactNode = props => (
  <StandAt {...props} />
)

interface StandProps {
  anchor: StandOn | readonly StandOn[] // 立てる先（アンカーの物か紙）
  align?: StandAlign // 上下に立てるときの横のそろえ方（無ければ左の端）
  span?: boolean
  edgePinned?: boolean
  label?: string
  atElement?: RefObject<Element | null>
  children: ReactNode
}

export function StandAt({
  anchor,
  side = "below",
  span = false,
  edgePinned = false,
  label,
  turn = "opposite",
  minRoom = 0,
  through = false,
  align = "start",
  atElement,
  children,
}: StandProps & { side?: StandPlace; turn?: StandTurn; minRoom?: number; through?: boolean }) {
  const ctx = useContext(Context)
  const { panStageBy } = useActions()
  const anchors = useAnchorList(anchor)
  const measured = useAnchorRect(ctx, anchors, edgePinned, atElement)
  const pannable = useStage() !== NO_STAGE // 物をずらして見せられる（ステージの中）
  useSpanTint(ctx, anchors)
  const ref = useRef<HTMLDivElement>(null)
  const pointerAway = usePointerAway(ctx, anchors, ref)
  const [size, setSize] = useState<Size | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () =>
      setSize(s =>
        s && s.w === el.offsetWidth && s.h === el.offsetHeight ? s : { w: el.offsetWidth, h: el.offsetHeight },
      )
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  })
  if (!ctx?.layer || !measured || pointerAway) return null
  const { rect, clip, area } = measured
  const whole = { x: 0, y: 0, ...area }
  const room = roomBeside(rect, area, side)
  const out =
    edgePinned && (topEdgeOut(rect, clip ? intersectRect(clip, whole) : whole) || (pannable && room < minRoom))
  const centered = { ...rect, x: (area.w - rect.w) / 2, y: (area.h - rect.h) / 2 }
  const at = !size
    ? { x: rect.x, y: rect.y + rect.h }
    : out
      ? standBeside(rect, size, side, align)
      : standAt(rect, size, area, side, turn, align)
  const shape = measured.path ? measured.path.map(p => ({ x: p.x - at.x, y: p.y - at.y })) : null
  const facing = size
    ? {
        anchor: { x: rect.x - at.x, y: rect.y - at.y, w: rect.w, h: rect.h },
        size,
        // ステージの外では、縮めずに起点をずらして範囲の中へ寄せるので、範囲の幅まで使える
        room: pannable ? room : area.w - 2 * STAND_MARGIN,
      }
    : null
  const away: StandAway | typeof NOT_AWAY = out
    ? {
        pin: (p, pad = STAND_MARGIN) => {
          const inStand = { x: at.x + p.x, y: at.y + p.y }
          const pinned = pointInto(clip ? pointInto(inStand, clip, pad) : inStand, whole, pad)
          return { x: pinned.x - at.x, y: pinned.y - at.y }
        },
        show: () => {
          showAnchors(ctx, anchors, panStageBy)
        },
        afterShow: roomBeside(centered, area, side) < minRoom ? "pointer" : "stand",
      }
    : NOT_AWAY
  return createPortal(
    // biome-ignore lint/a11y/useSemanticElements: スタンドは中身を束ねる箱で、入力Formのまとまり（fieldset）ではない
    <div
      ref={ref}
      className={styles.stand}
      role="group"
      aria-label={label}
      style={{
        left: at.x,
        top: at.y,
        width: span ? rect.w : undefined,
        visibility: size ? undefined : "hidden",
        ...(through ? { pointerEvents: "none" } : {}),
      }}
      data-stand
      {...KEEP_INSIDE}
    >
      <AwayContext.Provider value={away}>
        <ShapeContext.Provider value={shape}>
          <FacingContext.Provider value={facing}>{children}</FacingContext.Provider>
        </ShapeContext.Provider>
      </AwayContext.Provider>
    </div>,
    ctx.layer,
  )
}

// 乗せている間だけ立てる字のアンカー（hover）にだけ描いた物のスタンドで、ポインタがその字の上にもスタンドの上にも無く、書く所もその字の中に無いか（ほかの物は、いつも false）
function usePointerAway(
  ctx: StandContext | null,
  anchors: readonly StandOn[],
  stand: RefObject<HTMLDivElement | null>,
): boolean {
  const version = useSyncExternalStore(ctx?.anchors.subscribe ?? noSubscribe, ctx?.anchors.snapshot ?? zero)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 字のアンカーが知らせ直すたび（version）に見直す
  const hoverOnly = useMemo(() => {
    const places = ctx ? anchors.map(a => placeOf(ctx.anchors, a)) : []
    return places.length > 0 && places.every(p => p?.hover)
  }, [ctx, anchors, version])
  // biome-ignore lint/correctness/useExhaustiveDependencies: 字のアンカーが知らせ直すたび（version）に見直す
  const caretIn = useMemo(
    () =>
      ctx !== null &&
      anchors.some(
        a =>
          !isPaper(a) &&
          isSpanAnchor(a) &&
          ctx.anchors.texts(a.field).some(held => {
            if (held.stands !== "hover" || held.caret === NO_CARET) return false
            const drawn = held.toDrawn(a)
            return drawn !== GONE && held.caret >= drawn.start && held.caret <= drawn.end
          }),
      ),
    [ctx, anchors, version],
  )
  const [away, setAway] = useState(true)
  useEffect(() => {
    if (!ctx || !hoverOnly) return
    const onMove = (e: PointerEvent) => {
      const onStand = e.target instanceof Node && stand.current?.contains(e.target) === true
      const onText = anchors.some(a =>
        (placeOf(ctx.anchors, a)?.boxes ?? []).some(b =>
          [...b.getClientRects()].some(
            r => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom,
          ),
        ),
      )
      setAway(!onStand && !onText)
    }
    document.addEventListener("pointermove", onMove, true)
    return () => document.removeEventListener("pointermove", onMove, true)
  }, [ctx, anchors, hoverOnly, stand])
  return hoverOnly && away && !caretIn
}

// スパンの字を薄く塗る名前（CSS の ::highlight() で色を付ける。anchors.module.css）
const SPAN_HIGHLIGHT = "matomezu-span"

// スタンドが指すスパンの字を、そのフィールドの字のアンカーの全部（立て方を問わない）で薄く塗る（スタンドを立てていない間も）
function useSpanTint(ctx: StandContext | null, anchors: readonly StandOn[]): void {
  const version = useSyncExternalStore(ctx?.anchors.subscribe ?? noSubscribe, ctx?.anchors.snapshot ?? zero)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 字のアンカーが知らせ直すたび（version）に引き直す
  const ranges = useMemo(
    () =>
      ctx
        ? anchors.flatMap(a =>
            isPaper(a) || !isSpanAnchor(a) ? [] : ctx.anchors.texts(a.field).flatMap(held => rangesIn(held, a)),
          )
        : [],
    [ctx, anchors, version],
  )
  useHighlightRanges(SPAN_HIGHLIGHT, ranges)
}

// 立てる先 anchor（いくつも）の並び（同じ物を指す間は同じ並び）
function useAnchorList(anchor: StandOn | readonly StandOn[]): readonly StandOn[] {
  const list = Array.isArray(anchor) ? (anchor as readonly StandOn[]) : [anchor as StandOn]
  const key = list.map(onKey).join(" ")
  // biome-ignore lint/correctness/useExhaustiveDependencies: 指す物は key で比べる
  return useMemo(() => list, [key])
}

// ステージのアンカーの表 ctx で、立てる先 ids（アンカーの物か紙）を見せる: 物を囲む Revealable に頼んでから、紙をなめらかにずらして物を表示領域の真ん中へ動かす
// （倍率は変えない。紙の端で、ずらせる所まで）。どれも描かれていなければ何もせず false
function showAnchors(
  ctx: StandContext,
  ids: readonly StandOn[],
  panStageBy: (dx: number, dy: number) => void,
): boolean {
  const layer = ctx.layer
  const view = viewOf(ctx)
  if (!layer || !view) return false
  const found = ids.flatMap(anchor => {
    const place = placeOf(ctx.anchors, anchor)
    return place ? [{ place, id: onKey(anchor) }] : []
  })
  const now = revealedRect(layer, view, found)
  if (!now) return false
  const by = revealShift(now, { w: layer.clientWidth, h: layer.clientHeight })
  glidePan((dx, dy) => panStageBy(dx, dy), by.x, by.y)
  return true
}

// 見せてと頼まれた物（ステージごとのプラグイン状態の revealing。郵便の行き先を開いたときなど）を、描かれたら見せて、頼みを消す（ほかのページを開いたあとは、描かれるのを待つ）
function RevealRequested({ ctx }: { ctx: StandContext }) {
  const ids = useRevealRequest(ctx.place.stage)
  const clear = useClearRevealRequest()
  const { panStageBy } = useActions()
  const version = useSyncExternalStore(ctx.anchors.subscribe, ctx.anchors.snapshot)
  // biome-ignore lint/correctness/useExhaustiveDependencies: アンカーが描かれるたび（version）に見直す
  useEffect(() => {
    if (ids && showAnchors(ctx, ids, panStageBy)) clear(ctx.place.stage)
  }, [ids, ctx, panStageBy, clear, version])
  return null
}

// 物を描いた所 found（描いた所とアンカーの id）を、ステージの表示領域 view の中で囲む Revealable に見えるようにと頼んでから、まとめて囲む四角（base の左上から。無ければ null）
function revealedRect(base: Element, view: Element, found: readonly { place: Place; id: string }[]): Rect | null {
  for (const { place, id } of found) revealAround(place.el, view, id)
  return (
    measureIn(
      base,
      found.map(f => f.place),
    )?.rect ?? null
  )
}

// 立てる先（アンカーの物か紙）の要素の四角と、clipped なら囲む Revealable の見える所（どちらもスタンドのレイヤーの左上から）と、レイヤー（置ける範囲）の大きさ。
// パン・倍率・大きさ・スクロールと、レイヤーの大きさ（ステージの幅が動くなど）が変われば測り直す
function useAnchorRect(
  ctx: StandContext | null,
  ids: readonly StandOn[],
  clipped: boolean,
  atElement?: RefObject<Element | null>,
): Measured | null {
  const stage = useStage()
  const zoom = stage === NO_STAGE ? undefined : stage.zoom
  const pan = useStagePan()
  const version = useSyncExternalStore(ctx?.anchors.subscribe ?? noSubscribe, ctx?.anchors.snapshot ?? zero)
  const [tick, setTick] = useState(0)
  const measure = useCallback((): Measured | null => {
    if (!ctx?.layer) return null
    const places = ids.map(id => placeOf(ctx.anchors, id))
    const atEl = atElement?.current
    return measureIn(
      ctx.layer,
      atEl && places.length === 1 && places[0] ? [{ ...places[0], boxes: [atEl] }] : places,
      clipped ? (viewOf(ctx) ?? undefined) : undefined,
      ids.length === 1 && typeof ids[0] === "string" ? ctx.anchors.shape(ids[0]) : undefined,
    )
  }, [ctx, ids, clipped, atElement])
  const [measured, setMeasured] = useState<Measured | null>(null)
  // 開いている物（ブックか、ブックの外のページ）のデータ（物の位置や大きさが変わる）
  const pages = useOpenedPages()
  // パン・倍率・アンカー・開いている物のデータが替わったとき、紙が動き終えるまで（なめらかに移す間も）コマごとに測る
  // biome-ignore lint/correctness/useExhaustiveDependencies: パン・倍率・アンカーの表・開いている物のデータ・スクロールが変わるたびに測り直す
  useLayoutEffect(() => {
    let frame = 0
    const until = performance.now() + ZOOM_MS + 50
    const step = () => {
      setMeasured(prev => same(prev, measure()))
      if (performance.now() < until) frame = requestAnimationFrame(step)
    }
    step()
    return () => cancelAnimationFrame(frame)
  }, [measure, pan, zoom, version, tick, pages])
  // 中のスクロール（リストなど）と、表示領域の大きさの変化
  useEffect(() => {
    const again = () => setTick(n => n + 1)
    window.addEventListener("scroll", again, true)
    window.addEventListener("resize", again)
    return () => {
      window.removeEventListener("scroll", again, true)
      window.removeEventListener("resize", again)
    }
  }, [])
  // アンカーの物の大きさの変化（リストの大きさを変えて行の幅が変わったなど）と、レイヤーの大きさの変化（右サイドパネルの開け閉めでステージの幅が動くなど）
  // biome-ignore lint/correctness/useExhaustiveDependencies: アンカーの表が変わるたびに見張り直す
  useEffect(() => {
    if (!ctx || typeof ResizeObserver === "undefined") return
    const watch = new ResizeObserver(() => setTick(n => n + 1))
    if (ctx.layer) watch.observe(ctx.layer)
    for (const id of ids) {
      const place = placeOf(ctx.anchors, id)
      if (place) watch.observe(place.el)
    }
    if (atElement?.current) watch.observe(atElement.current)
    return () => watch.disconnect()
  }, [ctx, ids, version])
  // アンカーの物か、それを囲む要素の動き（CSS のアニメーションとトランジション。コントロールセンターで出す方に替わった画面が上から滑り込むなど）:
  // 動いている間はコマごとに、止まったらもう一度測る（動きの途中で描かれたスタンドが、途中の位置に残らない）。
  // 描いたときにもう動いていた物も追う（隠れていた画面が見えて物がアンカーを知らせるのは、滑り込み始めたあと）
  // biome-ignore lint/correctness/useExhaustiveDependencies: アンカーの表が変わるたびに見張り直す
  useEffect(() => {
    if (!ctx || typeof document.getAnimations !== "function") return
    const els = ids.flatMap(id => placeOf(ctx.anchors, id)?.el ?? [])
    if (els.length === 0) return
    const moves = (a: Animation) => {
      const target = a.effect instanceof KeyframeEffect ? a.effect.target : null
      return a.playState === "running" && target !== null && els.some(el => target.contains(el))
    }
    let frame = 0
    const follow = () => {
      if (frame !== 0) return
      const step = () => {
        setTick(n => n + 1)
        frame = document.getAnimations().some(moves) ? requestAnimationFrame(step) : 0
      }
      if (document.getAnimations().some(moves)) frame = requestAnimationFrame(step)
    }
    const ended = (e: Event) => {
      if (e.target instanceof Element && els.some(el => (e.target as Element).contains(el))) setTick(n => n + 1)
    }
    follow()
    window.addEventListener("animationstart", follow, true)
    window.addEventListener("transitionstart", follow, true)
    window.addEventListener("animationend", ended, true)
    window.addEventListener("transitionend", ended, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("animationstart", follow, true)
      window.removeEventListener("transitionstart", follow, true)
      window.removeEventListener("animationend", ended, true)
      window.removeEventListener("transitionend", ended, true)
    }
  }, [ctx, ids, version])
  return measured
}

// 測ったアンカー: 要素をまとめて囲む四角（rect）と、要素を囲む Revealable の見える所（clip。測らないか、囲む物が無ければ null）と、形の点（path。layer の左上から。形が無ければ null）と、
// layer（スタンドを置ける範囲）の大きさ（area。アンカーが動かずに範囲の幅だけが変わっても、置き直すため）
interface Measured {
  rect: Rect
  clip: Rect | null
  path: readonly Point[] | null
  area: Size
}

// 物を描いた所 places（描かれていない物は undefined）の箱をまとめて囲む四角（layer の左上から。どれも無ければ null）。
// outer を渡せば、囲む要素を囲む Revealable（outer の内側だけ。中の物の見え方を自分で変える物）の四角を重ねて、物ごとの見える所をまとめた物も測る
function measureIn(
  layer: Element,
  places: readonly (Place | undefined)[],
  outer?: Element,
  shape?: Element,
): Measured | null {
  const found = places.filter((p): p is Place => p !== undefined)
  if (found.length === 0) return null
  const els = found.map(p => p.el)
  const base = layer.getBoundingClientRect()
  const local = (r: ScreenRect): Rect => ({ x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height })
  const rect = unionRect(found.flatMap(p => [...p.boxes.map(b => local(screenRect(b))), ...(p.rects ?? []).map(local)]))
  const path = shape ? shapePath(shape, base) : null
  const area = { w: layer.clientWidth, h: layer.clientHeight }
  if (!outer) return { rect, clip: null, path, area }
  const clips = found.flatMap(p => {
    const boxes = [
      ...revealablesAround(p.el, outer).map(at => local(at.getBoundingClientRect())),
      ...(p.seen ?? []).map(local),
    ]
    return boxes.length > 0 ? [boxes.reduce(intersectRect)] : []
  })
  return { rect, clip: clips.length === els.length ? unionRect(clips) : null, path, area }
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

const noSubscribe = () => () => {}
const zero = () => 0
const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b || (a !== null && b !== null && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h)
const samePath = (a: readonly Point[] | null, b: readonly Point[] | null) =>
  a === b ||
  (a !== null && b !== null && a.length === b.length && a.every((p, i) => p.x === b[i]?.x && p.y === b[i]?.y))
const same = (a: Measured | null, b: Measured | null): Measured | null =>
  a &&
  b &&
  sameRect(a.rect, b.rect) &&
  sameRect(a.clip, b.clip) &&
  samePath(a.path, b.path) &&
  a.area.w === b.area.w &&
  a.area.h === b.area.h
    ? a
    : b
