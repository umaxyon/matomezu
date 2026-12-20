// 幕から抜く所を測って描く部品: 指す物を抜いて重ねるモーダル（CutoutModal.tsx）と、抜いた所だけを押せる幕（PressCurtain.tsx）が使う
import { type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { sameData } from "../../../core/same"
import { CUTOUT_SNUG_MARK } from "../utils/layer"
import { bubbleAt, cornerBubbleAt, lastCornerAt, lowBubbleAt, type WindowBox } from "./cutout-place"
import styles from "./Dialog.module.css"

// 抜いた所の、指す物からのゆとり
const HOLE_GAP = 6

// 吹き出しを窓の隅に置くか: first は、抜いた所に重ならない隅を先に探し、無ければ横長で低くする（抜いた所が無ければ真ん中）。
// always は、抜いた所に重ならない隅を探し、無ければ右下の隅（畳んだ小さな吹き出し）
export type BubbleCorner = "first" | "always"

// 落ち着くまで待つ物: of が替わるたびに（ツアーのスポットなど）、画面の動き moving が止まり、測った物が続けて同じになるまで待つ
export interface Settle {
  of: unknown
  moving: () => boolean
  expects: boolean // 指す物が在るはずか（無いうちは、描かれるのを少し待つ）
}

// 落ち着いたと見るまで、続けて同じでいる時間と、待つ時間の上限（指す物が無いままなら、短いほうで諦める）（ミリ秒）
const STILL_MS = 80
const LIMIT_MS = 1800
const ABSENT_MS = 700

// settle を渡すと、描く抜いた所は open で、落ち着くまで settling が true（吹き出しは見せない）。その間の hole・at は測っている途中の物で、落ち着いたら動かない。
// 抜く所 hole（指す物が無ければ null）・一緒に抜く所 extra・吹き出し bubble の大きさ size と左上 at を、描くたびに測り直す（変わったときだけ描き直す）。
// どこに出しても指す物を隠すなら low が true で、吹き出しは印 data-low を付けて横長で低い形にする。corner なら、吹き出しを窓の隅に置く（BubbleCorner）
export function useHoles(
  target: () => WindowBox | null,
  also: (() => readonly WindowBox[]) | undefined,
  bubble: RefObject<HTMLElement | null>,
  settle?: Settle,
  corner?: BubbleCorner,
) {
  const [hole, setHole] = useState<WindowBox | null>(null)
  const [extra, setExtra] = useState<readonly WindowBox[]>([])
  const [size, setSize] = useState({ width: 0, height: 0, low: false })
  const [view, setView] = useState(viewNow)
  const [lowFor, setLowFor] = useState<string | null>(null) // 吹き出しを横長で低くして出す、抜いた所と窓の大きさ（placeKey）
  const of = settle?.of
  // 今の of になってからの様子: 落ち着いたか settled・画面が動いたか moved。of が替わったら、描く前に戻す
  const [kept, setPhase] = useState({ of, settled: false, moved: false })
  const phase = kept.of === of ? kept : { of, settled: false, moved: false }
  if (phase !== kept) setPhase(phase)
  const drawn = useRef<{ hole: WindowBox | null; extra: readonly WindowBox[] } | null>(null) // 前に落ち着いたときの、抜いた所
  const moving = useRef(settle?.moving)
  moving.current = settle?.moving
  const expects = useRef(false)
  expects.current = settle?.expects ?? false
  const progress = useRef({ of: undefined as unknown, since: 0, stillFrom: 0, key: "" })
  useEffect(() => {
    let frame = 0
    const watch = (key: string, absent: boolean) => {
      const moves = moving.current?.() ?? false
      const p = progress.current
      const now = performance.now()
      if (p.since === 0 || p.of !== of) progress.current = { of, since: now, stillFrom: now, key }
      else if (p.key !== key || moves) progress.current = { ...p, stillFrom: now, key }
      const { since, stillFrom } = progress.current
      const still = now - stillFrom >= STILL_MS && (!absent || now - since >= ABSENT_MS)
      if (still || now - since >= LIMIT_MS)
        setPhase(prev => (prev.of !== of || prev.settled ? prev : { ...prev, settled: true }))
      else if (moves) setPhase(prev => (prev.of !== of || prev.moved ? prev : { ...prev, moved: true }))
    }
    const measure = () => {
      const box = target()
      const next = box ? holeOf(box) : null
      setHole(prev => (sameBox(prev, next) ? prev : next))
      const more = next && also ? also().map(holeOf) : []
      setExtra(prev => (prev.length === more.length && prev.every((b, i) => sameBox(b, more[i] ?? null)) ? prev : more))
      setView(prev => (sameData(prev, viewNow()) ? prev : viewNow()))
      const b = bubble.current
      if (b) {
        const now = { width: b.offsetWidth, height: b.offsetHeight, low: b.dataset.low !== undefined }
        setSize(prev => (sameData(prev, now) ? prev : now))
      }
      if (moving.current)
        watch(
          JSON.stringify([next, more, viewNow(), b && [b.offsetWidth, b.offsetHeight, b.dataset.low]]),
          expects.current && !next,
        )
      frame = requestAnimationFrame(measure)
    }
    measure()
    return () => cancelAnimationFrame(frame)
  }, [target, also, bubble, of])
  // いつもの形で測って、どこに出しても指す物を隠すなら、抜いた所か窓の大きさか隅に置くかが変わるまで、横長で低い形にする
  const placeKey = JSON.stringify([hole, extra, view, corner])
  const low = lowFor === placeKey
  const beside = low ? null : placed(hole, extra, size, view, corner)
  const covers = !low && !size.low && beside === null
  useLayoutEffect(() => {
    if (covers) setLowFor(placeKey)
  }, [covers, placeKey])
  const settling = settle !== undefined && !phase.settled
  useEffect(() => {
    if (!settling) drawn.current = { hole, extra }
  })
  const started = drawn.current !== null // 1 度でも落ち着いたか
  // 落ち着くまで抜いておく所: 画面が動かなければ前の所のまま（幕だけにすると、次へ進むたびに暗くまたたく）、動いたらどこも抜かない
  const open = !settling ? { hole, extra } : phase.moved || !drawn.current ? { hole: null, extra: [] } : drawn.current
  return {
    hole,
    extra,
    size,
    low,
    settling,
    started,
    open,
    at: beside ?? lowBubbleAt(hole ?? { left: 0, top: 0, ...view }, size, view),
  }
}

// 横長で低くしないときの吹き出しの左上（どこに出しても抜いた所を隠せば null）
function placed(
  hole: WindowBox | null,
  extra: readonly WindowBox[],
  size: { width: number; height: number },
  view: { width: number; height: number },
  corner: BubbleCorner | undefined,
): { left: number; top: number } | null {
  if (corner === undefined || (corner === "first" && !hole)) return bubbleAt(hole, size, view, extra)
  const avoid = hole ? [hole, ...extra] : []
  return cornerBubbleAt(size, avoid, view) ?? (corner === "always" ? lastCornerAt(size, view) : null)
}

// 今の窓の大きさ
const viewNow = () => ({ width: innerWidth, height: innerHeight })

// 抜いた所の角の丸みと枠の太さ（Dialog.module.css の cutoutHole と同じ）
const HOLE_RADIUS = 8
const FRAME_WIDTH = 3

// 角の丸い四角 1 つ（inset だけ内側に寄せる）
function HoleRect({ at, inset = 0, fill }: { at: WindowBox; inset?: number; fill: string }) {
  return (
    <rect
      x={at.left + inset}
      y={at.top + inset}
      width={Math.max(0, at.width - 2 * inset)}
      height={Math.max(0, at.height - 2 * inset)}
      rx={HOLE_RADIUS - inset}
      fill={fill}
    />
  )
}

// 抜く所がいくつもあるときの幕: 窓の全体から四角を抜いて幕の色で塗り、抜いた所を枠で囲む。
// 重なる四角は 1 つにつながった形として抜き、枠はその外側の縁だけに引く
export function Holes({ holes }: { holes: readonly WindowBox[] }) {
  const id = useId()
  return (
    <svg className={styles.cutoutCurtain} aria-hidden="true" width="100%" height="100%">
      <mask id={`${id}shade`}>
        <rect width="100%" height="100%" fill="white" />
        {holes.map((h, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 位置が同じ四角もあり、並びの番号のほかに見分ける物が無い
          <HoleRect key={i} at={h} fill="black" />
        ))}
      </mask>
      <mask id={`${id}frame`}>
        {[0, FRAME_WIDTH].flatMap(inset =>
          holes.map((h, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 同じ
            <HoleRect key={`${inset}:${i}`} at={h} inset={inset} fill={inset === 0 ? "white" : "black"} />
          )),
        )}
      </mask>
      <rect className={styles.cutoutShade} width="100%" height="100%" mask={`url(#${id}shade)`} />
      <rect className={styles.cutoutFrame} width="100%" height="100%" mask={`url(#${id}frame)`} />
      {holes.map((h, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 同じ
        <g key={i} data-cutout-frame>
          <HoleRect at={h} fill="none" />
        </g>
      ))}
    </svg>
  )
}

// 四角 r を抜く所: 周りに少し空ける（snug なら空けない）。窓の端では、枠が見えるよう窓の中に収める（窓の外にある物はそのまま）
function holeOf(r: WindowBox): WindowBox {
  const gap = r.snug ? 0 : HOLE_GAP
  const left = r.left - gap
  const top = r.top - gap
  const right = r.left + r.width + gap
  const bottom = r.top + r.height + gap
  const inside = { left: Math.max(0, left), top: Math.max(0, top) }
  const width = Math.min(innerWidth, right) - inside.left
  const height = Math.min(innerHeight, bottom) - inside.top
  return width > 0 && height > 0
    ? { ...inside, width, height }
    : { left, top, width: right - left, height: bottom - top }
}

// 要素 els を囲む窓の中の四角（大きさの無い要素は除く。どれも無ければ null）。縁のとおりに囲む印のある要素 1 つなら snug
export function boxAround(els: readonly Element[]): WindowBox | null {
  const rs = els.map(el => el.getBoundingClientRect()).filter(r => r.width > 0 || r.height > 0)
  if (rs.length === 0) return null
  const left = Math.min(...rs.map(r => r.left))
  const top = Math.min(...rs.map(r => r.top))
  const right = Math.max(...rs.map(r => r.right))
  const bottom = Math.max(...rs.map(r => r.bottom))
  const snug = els.length === 1 && els[0]?.hasAttribute(CUTOUT_SNUG_MARK) === true
  return { left, top, width: right - left, height: bottom - top, ...(snug ? { snug } : {}) }
}

const sameBox = (a: WindowBox | null, b: WindowBox | null): boolean =>
  a === b ||
  (a !== null && b !== null && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height)
