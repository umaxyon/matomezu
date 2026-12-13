// 文字を打つ入力Form（テキストForm）: 1 行の TextField（input の text・search）と、複数行の TextArea（textarea）。
// 受ける props は input・textarea のもの（value・onChange・ref など）で、そのまま渡す。足すのは入力補助パネル（assist.tsx）だけ:
// 焦点がある間だけ右の端に補助を開くボタンを出し、打つたびに入力サジェストを聞き、入力Form を補助から見た入力Form（TextTarget）として名乗る。
// 焦点が補助へ移っても、呼ぶ側の onBlur は呼ばない（補助から外へ焦点が移ったときに呼ぶ）。assists={false} なら補助を出さない（補助のパネルの中の入力Form など）
import {
  type FocusEvent,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  type TextareaHTMLAttributes,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"
import { layerOf } from "../utils/layer"
import { useTextAssist } from "./assist"
import { bindTextTarget, newTextTargetKey, type TextTarget } from "./focus"
import styles from "./TextField.module.css"
import { bindAssistArea, type FieldRange, fieldCaretRect, insertIntoField, widenedBy } from "./text-target"

type FieldElement = HTMLInputElement | HTMLTextAreaElement

export function TextField({
  ref,
  type = "text",
  assists = true,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & {
  ref?: Ref<HTMLInputElement>
  type?: "text" | "search"
  assists?: boolean
}) {
  const field = useAssistedField<HTMLInputElement>(ref, assists, props)
  return (
    <>
      <input {...props} {...field.props} type={type} />
      {field.overlay}
    </>
  )
}

export function TextArea({
  ref,
  assists = true,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement>; assists?: boolean }) {
  const field = useAssistedField<HTMLTextAreaElement>(ref, assists, props)
  return (
    <>
      <textarea {...props} {...field.props} />
      {field.overlay}
    </>
  )
}

type FieldHandlers<E extends FieldElement> = Pick<
  HTMLAttributes<E>,
  "className" | "style" | "onFocus" | "onBlur" | "onKeyDown" | "onKeyUp" | "onPointerUp" | "onInput"
>

// 補助の付いた入力Form の、要素に渡す物（ref とハンドラ）と、窓の上に重ねる物
function useAssistedField<E extends FieldElement>(ref: Ref<E> | undefined, assists: boolean, given: FieldHandlers<E>) {
  const el = useRef<E>(null)
  useImperativeHandle(ref, () => el.current as E)
  const [key] = useState(newTextTargetKey)
  const kept = useRef<FieldRange | null>(null) // 焦点が外れたときの選び（補助から挿す所）
  const padEnd = useRef(0) // 呼ぶ側が決めた右の内側の空き

  const rangeOf = useCallback((): FieldRange => {
    const f = el.current
    if (!f) return { start: 0, end: 0 }
    if (document.activeElement !== f && kept.current) return kept.current
    return { start: f.selectionStart ?? f.value.length, end: f.selectionEnd ?? f.value.length }
  }, [])
  const [target, setTarget] = useState<TextTarget | null>(null)
  useLayoutEffect(() => {
    const f = el.current
    if (!f || !assists) return
    const t: TextTarget = {
      key,
      element: f,
      before: () => f.value.slice(0, rangeOf().start),
      insert: (text, replaces) => {
        const range = rangeOf()
        insertIntoField(f, widenedBy(range, f.value.slice(0, range.start), replaces), text)
        kept.current = null
      },
      caretRect: () => fieldCaretRect(f, rangeOf().start),
    }
    setTarget(t)
    return bindTextTarget(f, t)
  }, [key, assists, rangeOf])

  const assist = useTextAssist<E>(assists ? target : null, given)
  const count = assists && assist.focused && target ? assist.count : 0
  const width = count * BUTTON_WIDTH
  return {
    props: {
      ref: el,
      // ボタンの幅だけ、右の内側を空ける（字がボタンの下に入らない）
      style: count > 0 ? { ...given.style, paddingInlineEnd: padEnd.current + width + INSET } : given.style,
      onFocus: (e: FocusEvent<E>) => {
        if (!assist.focused) padEnd.current = Number.parseFloat(getComputedStyle(e.currentTarget).paddingInlineEnd) || 0
        assist.onFocus(e)
      },
      onBlur: (e: FocusEvent<E>) => {
        const f = e.currentTarget
        kept.current = { start: f.selectionStart ?? 0, end: f.selectionEnd ?? 0 }
        assist.onBlur(e)
      },
      onKeyDown: (e: KeyboardEvent<E>) => {
        if (assist.onKeyDown(e)) return
        given.onKeyDown?.(e)
      },
      onKeyUp: (e: KeyboardEvent<E>) => {
        given.onKeyUp?.(e)
        assist.onCaret()
      },
      onPointerUp: (e: PointerEvent<E>) => {
        given.onPointerUp?.(e)
        assist.onCaret()
      },
      onInput: (e: Parameters<NonNullable<FieldHandlers<E>["onInput"]>>[0]) => {
        given.onInput?.(e)
        if (assists) assist.refresh()
      },
    },
    overlay: (
      <>
        {count > 0 && target ? (
          <AssistButtons target={target} width={width}>
            {assist.buttons}
          </AssistButtons>
        ) : null}
        {assist.overlay}
      </>
    ),
  }
}

// 補助を開くボタン 1 つの幅（px）
const BUTTON_WIDTH = 20
// ボタンの並びと、入力Form の右の端（複数行なら上の端も）とのすき間（px）
const INSET = 4
// ボタンの並びの高さ（px）
const BUTTONS_HEIGHT = 20

// ボタンの並びを置く所（画面の上の位置）: 入力Form の中の、枠とスクロールバーを除いた右の端から INSET 内側。
// 1 行の入力Form は縦の真ん中、複数行は上の端から INSET 下。
// 1 行の input の clientLeft・clientWidth は、ブラウザ（Windows の Chrome など）によって内側の余白も除くので使わず、外の箱と枠の太さで測る
const placeOf = (field: HTMLElement) => {
  const r = field.getBoundingClientRect()
  if (!(field instanceof HTMLTextAreaElement))
    return {
      right: r.right - (Number.parseFloat(getComputedStyle(field).borderRightWidth) || 0) - INSET,
      top: r.top + (r.height - BUTTONS_HEIGHT) / 2,
    }
  return { right: r.left + field.clientLeft + field.clientWidth - INSET, top: r.top + field.clientTop + INSET }
}
type Place = ReturnType<typeof placeOf> & { shown: boolean }
const samePlace = (a: Place, b: Place) => a.right === b.right && a.top === b.top && a.shown === b.shown

// 中を切る overflow の値
const CLIPS = /^(auto|scroll|hidden|clip)$/
// 入力Form の見える範囲（画面の上の位置）: 中を切る祖先（スクロールする物など）の、枠とスクロールバーを除いた内側を重ねた範囲
const clipOf = (field: HTMLElement) => {
  let clip = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
  for (let el = field.parentElement; el; el = el.parentElement) {
    const css = getComputedStyle(el)
    if (!CLIPS.test(css.overflowX) && !CLIPS.test(css.overflowY)) continue
    const r = el.getBoundingClientRect()
    const left = r.left + el.clientLeft
    const top = r.top + el.clientTop
    clip = {
      left: Math.max(clip.left, left),
      top: Math.max(clip.top, top),
      right: Math.min(clip.right, left + el.clientWidth),
      bottom: Math.min(clip.bottom, top + el.clientHeight),
    }
  }
  return clip
}
// 置く所 p の、幅 width のボタンの並びが、見える範囲 clip に収まるか（はみ出す並びは見せない）
const fitsIn = (clip: ReturnType<typeof clipOf>, p: ReturnType<typeof placeOf>, width: number) =>
  p.right - width >= clip.left - 0.5 &&
  p.right <= clip.right + 0.5 &&
  p.top >= clip.top - 0.5 &&
  p.top + BUTTONS_HEIGHT <= clip.bottom + 0.5

// 補助を開くボタンの並び（幅 width）: 入力Form の右の端の内側（スクロールバーの左）に、窓の上に重ねて出す。その入力Form の補助と名乗る。
// 入力Form とダイアログの大きさが変わったとき・スクロールと窓の大きさが変わったときに測り直す。
// 入力Form がスクロールで隠れ、並びが見える範囲からはみ出すときは見せない（描いたままにして、補助と名乗るのと原点の測りを保つ）
function AssistButtons({ target, width, children }: { target: TextTarget; width: number; children: ReactNode }) {
  const field = target.element
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(() => ({ ...placeOf(field), shown: true }))
  useLayoutEffect(() => {
    const move = () => {
      // 置く所は、層の原点からの位置。層（ダイアログ）が transform・translate などを持つと、窓に固定して置く物はその層を基準に置かれる。
      // 原点は、置いた並びの窓の上の位置と style の差で測る
      const el = box.current
      const r = el?.getBoundingClientRect()
      const origin =
        el && r
          ? { x: r.left - Number.parseFloat(el.style.left), y: r.top - Number.parseFloat(el.style.top) }
          : { x: 0, y: 0 }
      const p = placeOf(field)
      const next = { right: p.right - origin.x, top: p.top - origin.y, shown: fitsIn(clipOf(field), p, width) }
      setAt(now => (samePlace(now, next) ? now : next))
    }
    move()
    const observer = new ResizeObserver(move)
    observer.observe(field)
    const layer = field.closest("dialog")
    if (layer) observer.observe(layer)
    window.addEventListener("scroll", move, true)
    window.addEventListener("resize", move)
    const unbind = box.current ? bindAssistArea(box.current, target.key) : undefined
    return () => {
      observer.disconnect()
      window.removeEventListener("scroll", move, true)
      window.removeEventListener("resize", move)
      unbind?.()
    }
  }, [field, target.key, width])

  return createPortal(
    <div
      ref={box}
      className={styles.buttons}
      style={{
        left: at.right - width,
        top: at.top,
        width,
        height: BUTTONS_HEIGHT,
        visibility: at.shown ? undefined : "hidden",
      }}
    >
      {children}
    </div>,
    layerOf(field),
  )
}
