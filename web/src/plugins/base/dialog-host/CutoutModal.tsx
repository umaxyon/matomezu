// 指す物を抜いて重ねるモーダル: 窓の全体を幕で暗くし、指す物（target が返す窓の中の四角。要素からは boxAround で測る）の所だけ幕を抜いて枠で囲み、そばに吹き出し（children）を出す。
// 指す物と一緒に見せる物（also が返す四角。指す物のボタンが出した画面など）があれば、そこも幕を抜いて枠で囲む（吹き出しは、どれも隠さない所に出す。入る所が無ければ、指す物だけを避ける。どこに出しても指す物を隠すなら、横長で低くして窓の端に寄せる）。
// 吹き出しの中身は children が、指す物が在るかを受けて描く。指す物が無ければ（target が null）、幕を抜かずに吹き出しを窓の真ん中に、指すときより大きく出す。指す物が動けば（スクロール・窓の大きさ）、抜いた所と吹き出しも付いて動く。
// 出している間、後ろの操作は止め、キーはキーの範囲 keyScope だけで引く（後ろのキーバインドには渡さない。Escape もキーバインドで受ける）。
// 開くと focus に焦点を当てる。確かめるモーダル（Confirm など）をこの上に重ねて出せる（あとから開いた物が上）
import { type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react"
import { sameData } from "../../../core/same"
import { CUTOUT_MARK, CUTOUT_SNUG_MARK } from "../utils/layer"
import { bubbleAt, lowBubbleAt, type WindowBox } from "./cutout-place"
import styles from "./Dialog.module.css"

// 抜いた所の、指す物からのゆとり
const HOLE_GAP = 6

export function CutoutModal({
  label,
  target,
  also,
  focus,
  keyScope,
  wide = false,
  above,
  children,
}: {
  label: string
  target: () => WindowBox | null
  also?: () => readonly WindowBox[] // 一緒に見せる物（指す物が無いときは見せない）
  focus: RefObject<HTMLElement | null>
  keyScope: string
  wide?: boolean // 吹き出しを広く出す（中身に絵などを横に並べるとき）
  above?: string | undefined // 出している間に開くことのあるダイアログの id（替わったら、幕をその上に開き直す。あとから開いたモーダルが上に重なるため）
  children: (pointed: boolean) => ReactNode // 吹き出しの中身（pointed は、指す物が今の画面に在るか）
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const bubble = useRef<HTMLDivElement>(null)
  const [hole, setHole] = useState<WindowBox | null>(null)
  const [extra, setExtra] = useState<readonly WindowBox[]>([])
  const [size, setSize] = useState({ width: 0, height: 0, low: false })
  const [view, setView] = useState(viewNow)
  const [lowFor, setLowFor] = useState<string | null>(null) // 吹き出しを横長で低くして出す、抜いた所と窓の大きさ（placeKey）
  useLayoutEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) d.showModal()
    focus.current?.focus()
    return () => d.close()
  }, [focus])
  // ダイアログが開いたあと（どの useLayoutEffect よりもあと）に、幕を閉じずに重ね直す
  const raised = useRef(above)
  useEffect(() => {
    const d = ref.current
    if (!d || raised.current === above) return
    raised.current = above
    d.close()
    d.showModal()
    focus.current?.focus()
  }, [above, focus])
  // ダイアログが開き直すと（寄せ方を替えた・React の StrictMode が作り直した）、above は替わらずに幕の上へ出るので、開いた知らせでも重ね直す
  useEffect(() => {
    const onToggle = (e: Event) => {
      const opened = e.target
      if ((e as ToggleEvent).newState !== "open" || !(opened instanceof HTMLDialogElement)) return
      if (opened === ref.current || !opened.matches("[data-dialog-frame]")) return
      ref.current?.close()
      ref.current?.showModal()
      focus.current?.focus()
    }
    document.addEventListener("toggle", onToggle, { capture: true }) // toggle は泡立たない
    return () => document.removeEventListener("toggle", onToggle, { capture: true })
  }, [focus])
  // 指す物と吹き出しと窓の大きさを、描くたびに測り直す（変わったときだけ描き直す）
  useEffect(() => {
    let frame = 0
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
      frame = requestAnimationFrame(measure)
    }
    measure()
    return () => cancelAnimationFrame(frame)
  }, [target, also])
  // いつもの形で測って、どこに出しても指す物を隠すなら、抜いた所か窓の大きさが変わるまで、横長で低い形にする
  const placeKey = JSON.stringify([hole, extra, view])
  const low = lowFor === placeKey
  const beside = low ? null : bubbleAt(hole, size, view, extra)
  const covers = !low && !size.low && beside === null
  useLayoutEffect(() => {
    if (covers) setLowFor(placeKey)
  }, [covers, placeKey])
  const at = beside ?? lowBubbleAt(hole ?? { left: 0, top: 0, ...view }, size, view)
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 押したのを後ろへ渡さないだけのポインタの操作で、キーはキーバインドで受ける
    <dialog
      ref={ref}
      className={styles.cutout}
      aria-label={label}
      data-key-scope={keyScope}
      data-key-stop=""
      {...{ [CUTOUT_MARK]: "" }}
      onCancel={e => e.preventDefault()} // Escape でブラウザが閉じるのを止める（閉じるかはキーバインドのコマンドが決める）
      onClick={e => e.stopPropagation()}
    >
      {hole && extra.length > 0 ? (
        <Holes holes={[hole, ...extra]} />
      ) : hole ? (
        <div className={styles.cutoutHole} style={{ ...hole }} />
      ) : (
        <div className={styles.cutoutCurtain} />
      )}
      <div
        ref={bubble}
        className={styles.cutoutBubble}
        data-centered={hole ? undefined : ""}
        data-wide={wide ? "" : undefined}
        data-low={low ? "" : undefined}
        style={{ left: at.left, top: at.top }}
      >
        {children(hole !== null)}
      </div>
    </dialog>
  )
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
function Holes({ holes }: { holes: readonly WindowBox[] }) {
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
