// 指す物を抜いて重ねるモーダル: 窓の全体を幕で暗くし、指す物（target が返す窓の中の四角。要素からは boxAround で測る）の所だけ幕を抜いて枠で囲み、そばに吹き出し（children）を出す。
// 吹き出しの中身は children が、指す物が在るかを受けて描く。指す物が無ければ（target が null）、幕を抜かずに吹き出しを窓の真ん中に出す。指す物が動けば（スクロール・窓の大きさ）、抜いた所と吹き出しも付いて動く。
// 出している間、後ろの操作は止め、どのキーも後ろのキーバインドには渡さない。Escape は onEscape、← は onPrev、→ は onNext に渡す。
// 開くと focus に焦点を当てる。確かめるモーダル（Confirm など）をこの上に重ねて出せる（あとから開いた物が上）
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react"
import { bubbleAt, type WindowBox } from "./cutout-place"
import styles from "./Dialog.module.css"

// 抜いた所の、指す物からのゆとり
const HOLE_GAP = 6

export function CutoutModal({
  label,
  target,
  focus,
  onEscape,
  onPrev,
  onNext,
  children,
}: {
  label: string
  target: () => WindowBox | null
  focus: RefObject<HTMLElement | null>
  onEscape?: () => void
  onPrev?: () => void
  onNext?: () => void
  children: (pointed: boolean) => ReactNode // 吹き出しの中身（pointed は、指す物が今の画面に在るか）
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const [hole, setHole] = useState<WindowBox | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) d.showModal()
    focus.current?.focus()
    return () => d.close()
  }, [focus])
  // 指す物と吹き出しの大きさを、描くたびに測り直す（変わったときだけ描き直す）
  useEffect(() => {
    let frame = 0
    const measure = () => {
      const box = target()
      const next = box ? holeOf(box) : null
      setHole(prev => (sameBox(prev, next) ? prev : next))
      const b = bubble.current
      if (b)
        setSize(prev =>
          prev.width === b.offsetWidth && prev.height === b.offsetHeight
            ? prev
            : { width: b.offsetWidth, height: b.offsetHeight },
        )
      frame = requestAnimationFrame(measure)
    }
    measure()
    return () => cancelAnimationFrame(frame)
  }, [target])
  const at = bubbleAt(hole, size, { width: innerWidth, height: innerHeight })
  return (
    <dialog
      ref={ref}
      className={styles.cutout}
      aria-label={label}
      onKeyDown={(e: KeyboardEvent) => {
        e.stopPropagation()
        const run = { Escape: onEscape, ArrowLeft: onPrev, ArrowRight: onNext }[e.key]
        if (e.key === "Escape" || run) e.preventDefault()
        run?.()
      }}
      onCancel={e => e.preventDefault()}
      onClick={e => e.stopPropagation()}
    >
      {hole ? <div className={styles.cutoutHole} style={{ ...hole }} /> : <div className={styles.cutoutCurtain} />}
      <div ref={bubble} className={styles.cutoutBubble} style={{ left: at.left, top: at.top }}>
        {children(hole !== null)}
      </div>
    </dialog>
  )
}

const holeOf = (r: WindowBox): WindowBox => ({
  left: r.left - HOLE_GAP,
  top: r.top - HOLE_GAP,
  width: r.width + HOLE_GAP * 2,
  height: r.height + HOLE_GAP * 2,
})

// 要素 els を囲む窓の中の四角（大きさの無い要素は除く。どれも無ければ null）
export function boxAround(els: readonly Element[]): WindowBox | null {
  const rs = els.map(el => el.getBoundingClientRect()).filter(r => r.width > 0 || r.height > 0)
  if (rs.length === 0) return null
  const left = Math.min(...rs.map(r => r.left))
  const top = Math.min(...rs.map(r => r.top))
  const right = Math.max(...rs.map(r => r.right))
  const bottom = Math.max(...rs.map(r => r.bottom))
  return { left, top, width: right - left, height: bottom - top }
}

const sameBox = (a: WindowBox | null, b: WindowBox | null): boolean =>
  a === b ||
  (a !== null && b !== null && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height)
