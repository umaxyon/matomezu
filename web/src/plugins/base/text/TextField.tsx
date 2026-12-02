// 文字を打つ入力Form（テキストForm）: 1 行の TextField（input の text・search）と、複数行の TextArea（textarea）。
// 受ける props は input・textarea のもの（value・onChange・ref など）で、そのまま渡す。足すのは入力の補助（assist.tsx）だけ:
// 焦点がある間だけ右の端に補助を開くボタンを出し、打つたびに候補を聞き、入力Form を字を挿す先（TextTarget）として名乗る。
// 焦点が補助へ移っても、呼ぶ側の onBlur は呼ばない（補助の外を押して閉じたときに呼ぶ）。assists={false} なら補助を出さない（補助のパネルの中の入力Form など）
import {
  type FocusEvent,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type TextareaHTMLAttributes,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { createPortal } from "react-dom"
import { useTextAssist } from "./assist"
import styles from "./TextField.module.css"
import {
  bindTextTarget,
  type FieldRange,
  fieldCaretRect,
  insertIntoField,
  newTextTargetKey,
  type TextTarget,
  widenedBy,
} from "./text-target"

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
  "className" | "style" | "onFocus" | "onBlur" | "onKeyDown" | "onInput"
>

// 補助の付いた入力Form の、要素に渡す物（ref と受け口）と、窓の上に重ねる物
function useAssistedField<E extends FieldElement>(ref: Ref<E> | undefined, assists: boolean, given: FieldHandlers<E>) {
  const el = useRef<E>(null)
  useImperativeHandle(ref, () => el.current as E)
  const [key] = useState(newTextTargetKey)
  const [focused, setFocused] = useState(false)
  const kept = useRef<FieldRange | null>(null) // 焦点が外れたときの選び（補助から挿す所）
  const deferred = useRef<FocusEvent<E> | null>(null) // 補助へ移ったので呼ばなかった、呼ぶ側の onBlur の知らせ
  const padEnd = useRef(0) // 呼ぶ側が決めた右の内側の空き
  const handlers = useRef(given)
  handlers.current = given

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

  const leave = useCallback(() => {
    const e = deferred.current
    deferred.current = null
    setFocused(false)
    if (e) handlers.current.onBlur?.(e)
  }, [])
  const assist = useTextAssist(assists ? target : null, leave)
  // 補助を閉じて焦点が戻ったら、呼ばなかった onBlur は捨てる（入力Form を離れていない）
  useEffect(() => {
    if (!focused) deferred.current = null
  }, [focused])

  const count = assists && focused && target ? assist.count : 0
  const width = count * BUTTON_WIDTH
  return {
    props: {
      ref: el,
      // ボタンの幅だけ、右の内側を空ける（字がボタンの下に入らない）
      style: count > 0 ? { ...given.style, paddingInlineEnd: padEnd.current + width } : given.style,
      onFocus: (e: FocusEvent<E>) => {
        if (!focused) padEnd.current = Number.parseFloat(getComputedStyle(e.currentTarget).paddingInlineEnd) || 0
        setFocused(true)
        if (deferred.current) {
          deferred.current = null
          return
        }
        handlers.current.onFocus?.(e)
      },
      onBlur: (e: FocusEvent<E>) => {
        const f = e.currentTarget
        kept.current = { start: f.selectionStart ?? 0, end: f.selectionEnd ?? 0 }
        if (assist.staysOn(e.relatedTarget)) {
          deferred.current = e
          return
        }
        setFocused(false)
        handlers.current.onBlur?.(e)
      },
      onKeyDown: (e: KeyboardEvent<E>) => {
        if (assist.onKeyDown(e)) return
        handlers.current.onKeyDown?.(e)
      },
      onInput: (e: Parameters<NonNullable<FieldHandlers<E>["onInput"]>>[0]) => {
        handlers.current.onInput?.(e)
        if (assists) assist.refresh()
      },
    },
    overlay: (
      <>
        {count > 0 && target ? (
          <AssistButtons field={target.element} width={width}>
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

// 補助を開くボタンの並び（幅 width）: 入力Form の右の端の内側（上寄せ）に、窓の上に重ねて出す
function AssistButtons({ field, width, children }: { field: HTMLElement; width: number; children: ReactNode }) {
  const [at, setAt] = useState<DOMRect>(() => field.getBoundingClientRect())
  useLayoutEffect(() => {
    const move = () => setAt(field.getBoundingClientRect())
    move()
    const observer = new ResizeObserver(move)
    observer.observe(field)
    window.addEventListener("scroll", move, true)
    window.addEventListener("resize", move)
    return () => {
      observer.disconnect()
      window.removeEventListener("scroll", move, true)
      window.removeEventListener("resize", move)
    }
  }, [field])
  return createPortal(
    <div
      className={styles.buttons}
      style={{ left: at.right - width - 2, top: at.top, width, height: Math.min(at.height, 28) }}
    >
      {children}
    </div>,
    field.closest("dialog") ?? document.body,
  )
}
