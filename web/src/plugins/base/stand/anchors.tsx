// スタンド: スタンド（Stand）は、アンカーの id を指して、その物のそばに立つ。スタンドはスタンドのレイヤー（スロット book-layers）に描かれ、
// 倍率では大きさを変えない。パン・倍率・リストのスクロールで物が動けば、付いて動く。
// 置ける範囲（スタンドのレイヤー）に入らなければ、反対の側へ回すか（StandAt の turn が none なら回さず）、範囲の中へ寄せる。edgePinned のスタンドは、アンカーの上の辺が見える所（範囲と、アンカーを囲む
// Revealable（リストの行の並びなど）の重なり）の外に出たら（StandAt の minRoom より、いつもの立ち位置から範囲の端までが狭いときも）寄せずに付いて行き、中の物は useStandAway で、縁に寄せる点と、その物を見せる
// （囲む物の中のスクロールと、紙をずらしてアンカーを真ん中へ）関数を受け取る。
// 線のように形を持つ物は、形の要素（SVG の polyline）を useAnchorShapeRef で同じ id に知らせる。スタンドの中の物は useStandShape で、形の点（スタンドの左上から）を受け取る。
// スタンドは、スパンを指せばその字の Range のそばに立つ。スタンドは always の字のアンカーに立て、無ければ hover の字のアンカーに立てる

import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { createPortal } from "react-dom"
import { type Anchor, isIdAnchor, isSpanAnchor } from "../../../core/annotation"
import type { Point, Rect, Size } from "../../../core/geom"
import { NO_STAGE } from "../../../core/stage"
import { GONE } from "../../../core/text-span"
import { useActions, useStage } from "../../../ui/view-hooks"
import { useHighlightRanges } from "../utils/highlight-ranges"
import { KEEP_INSIDE } from "../utils/keep-inside"
import { showAnchors, useStandContext } from "./anchor-context"
import { isPaper, onKey, PAPER, placeOf, rangesIn, type StandContext, type StandOn } from "./anchor-find"
import { noSubscribe, zero } from "./anchor-table"
import { NO_CARET } from "./anchor-text"
import styles from "./anchors.module.css"
import { GatheredPointers } from "./GatheredPointers"
import { useAnchorRect } from "./stand-measure"
import {
  clipPathOf,
  type Edge,
  edgeOut,
  intersectRect,
  noArea,
  pointInto,
  roomBeside,
  STAND_MARGIN,
  type StandAlign,
  type StandPlace,
  type StandSide,
  type StandTurn,
  standAt,
  standBeside,
} from "./stand-place"

// スタンドのレイヤー（ウィジェット stand-layer）: スタンドを描く所。ポインタは、中のスタンドだけが受ける
export function StandLayer() {
  const ctx = useStandContext()
  return (
    <div ref={ctx?.setLayer} className={styles.layer} data-stand-layer>
      {ctx && <GatheredPointers gathered={ctx.gathered} />}
    </div>
  )
}

// 立てる先 anchor（アンカーの物か紙）に重ねる枠（スタンドのレイヤーに描き、ポインタは通す）。物が動けば付いて動き、囲む Revealable の見える所で切れる。見た目は className が決める。描かれていなければ出さない
// el は、同じ物を 2 か所に描いているときに、枠を重ねる方の要素（無ければ、伝言などをそばに出す要素）
export function AnchorFrame({
  anchor,
  el,
  className,
  children,
}: {
  anchor: StandOn
  el?: Element
  className: string | undefined
  children?: ReactNode // 枠の中に描く物（あれば、枠は中の物の置き場で、付ける先の枠の目印 data-anchor-frame を付けない）
}) {
  const ctx = useStandContext()
  const anchors = useAnchorList(anchor)
  const measured = useAnchorRect(ctx, anchors, true, undefined, el)
  if (!ctx?.layer || !measured) return null
  const { rect, clip } = measured
  if (clip && (clip.lost || noArea(clip.seen))) return null
  return createPortal(
    <div
      className={className}
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
        clipPath: clip ? clipPathOf(rect, clip.seen) : undefined,
      }}
      data-anchor-frame={children === undefined ? true : undefined}
    >
      {children}
    </div>,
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

// 囲むスクロール（Revealable）の外に出たアンカーの、マークポインタをまとめる縁: 縁と、縁への近さ near（edgeOut）と、スクロールの見える所 seen
// （レイヤーの左上から）と、同じ縁の物に共通の鍵 key と、アンカーの鍵。囲むスクロールが無いか、それごと画面の外なら null（1 つずつ画面の縁に付ける）
export interface StandEdge {
  edge: Edge
  near: readonly number[]
  seen: Rect
  key: string
  anchor: string
}
const EdgeContext = createContext<StandEdge | null>(null)
export const useStandEdge = (): StandEdge | null => useContext(EdgeContext)
const edgeKey = (edge: Edge, seen: Rect): string =>
  [edge, ...[seen.x, seen.y, seen.w, seen.h].map(Math.round)].join(" ")

// スタンドを置いた所から見たアンカーの四角（スタンドの左上から）と、スタンドの大きさと、side のいつもの立ち位置から置ける範囲の端までの余地 room（roomBeside）。
// 中の物が、アンカーの方を指したり（吹き出しの尾など）、幅を合わせたりするのに使う（測り終えるまで null）
export interface StandFacing {
  anchor: Rect
  size: Size
  room: number
}
const FacingContext = createContext<StandFacing | null>(null)
export const useStandFacing = (): StandFacing | null => useContext(FacingContext)

// スタンドの中か（別のダイアログを開くとスタンドの外を押したことになる物が、中に重ねて出すために読む）
const InStandContext = createContext(false)
export const useInStand = (): boolean => useContext(InStandContext)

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
  const ctx = useStandContext()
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
  const { rect, area } = measured
  const clip = measured.clip?.seen
  const lost = measured.clip?.lost ?? null
  const whole = { x: 0, y: 0, ...area }
  const room = roomBeside(rect, area, side)
  const seen = clip ? intersectRect(clip, whole) : whole
  const beyond = edgePinned ? edgeOut(rect, { seen, lost }) : null
  const out = beyond !== null || (edgePinned && pannable && room < minRoom)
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
  // 囲むスクロールの外にあり、そのスクロールが見えていれば、その縁にまとめる
  const gather: StandEdge | null =
    beyond && clip && !noArea(seen)
      ? { ...beyond, seen, key: edgeKey(beyond.edge, seen), anchor: onKey(anchors[anchors.length - 1] ?? PAPER) }
      : null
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
        <EdgeContext.Provider value={gather}>
          <ShapeContext.Provider value={shape}>
            <FacingContext.Provider value={facing}>
              <InStandContext.Provider value={true}>{children}</InStandContext.Provider>
            </FacingContext.Provider>
          </ShapeContext.Provider>
        </EdgeContext.Provider>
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
