// 文字の装飾を見たまま編集する入力Form（contenteditable）。記号は見せず、太字・文字の色の区切りを span で描き、書き換えるたびに本文の文字列（rich.ts の記号の形）に戻して onChange に渡す。
// 字の並びと装飾は edit.ts で扱い、位置は平文の位置。value が外から変わったときだけ描き直す（打っている間の字の並びは入力Form のものを正とする）。
// ブラウザに任せない所: 改行（multiline のときだけ「\n」を足し、1 行なら足さない）、貼り付け（文字だけ。1 行なら改行を空白に。keepsPastedNewlines なら改行のまま）、落とす、ブラウザの太字などの装飾、元に戻す・やり直し（自前の履歴）。
// 日本語の変換中は描き直さず、変換を終えてから読む（onCompose には、変換中の字を、確定した本文と同じ形で知らせる。終えると NOT_COMPOSING。枠の幅を字に合わせて広げるのに使う）。maxLength は記号の形の字数で数え、超える書き換えは取り消す。accepts が断る書き換え（形に収まらないなど）も取り消す。
// 範囲を選ばずに装飾のボックスを押すと、その所から次に書く字にその装飾を付ける。
// newlineMarks の 1 行の入力Formは、字の改行を消さずに ↵ の印（書き換えられない 1 字）で見せる（Enter で改行は足さない）。
// 入力補助パネル（assist.tsx）を TextField と同じに受ける（補助から見た入力Form（TextTarget）として名乗り、打つたびに入力サジェストを聞き、焦点が補助へ移っても onBlur を呼ばない。焦点の受け渡しは useTextAssist が持つ）。assists={false} なら受けない
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { modPressed } from "../utils/ui"
import { useTextAssist } from "./assist"
import {
  charsOf,
  type Decoration,
  insertChars,
  restyle,
  type Style,
  type StyledChar,
  styleAt,
  styled,
  textOf,
} from "./edit"
import { bindTextTarget, newTextTargetKey, type TextTarget } from "./focus"
import { MARKER_BACKGROUND, markerVars } from "./marker"
import styles from "./RichInput.module.css"
import { NEWLINE_MARK, type RichMarks } from "./rich"
import { textColorVarName, textColorVars } from "./text-colors"
import { useMarkerColor, useTextColors } from "./use-text-colors"

// 変換中の字が無いときの値（変換中の字はどんな文字列にもなるので、文字列でない定数）
export const NOT_COMPOSING: unique symbol = Symbol("not composing")

// 装飾のボックス（RichBar）が入力Form に頼む物: 装飾を付ける・補助から見た入力Form（補助を受けなければ null）・入力Form の要素（そばにスタンドを立てる。描いていなければ null）
export interface RichInputHandle {
  decorate(d: Decoration): void
  readonly textTarget: TextTarget | null
  readonly element: HTMLElement | null
}

interface Selection {
  start: number
  end: number
}

const HISTORY_MAX = 200

export function RichInput({
  ref,
  value,
  onChange,
  onCompose,
  multiline,
  marks,
  newlineMarks = false,
  keepsPastedNewlines = false,
  maxLength = Number.POSITIVE_INFINITY,
  accepts,
  id,
  label,
  className,
  style,
  autoFocus,
  onKeyDown,
  onFocus,
  onBlur,
  onPointerDown,
  data,
  placeholder,
  assists = true,
  disabled = false,
}: {
  ref?: Ref<RichInputHandle>
  value: string
  onChange: (text: string) => void
  onCompose?: (text: string | typeof NOT_COMPOSING) => void // 変換中の字（確定する前）。変換を終えたら NOT_COMPOSING
  multiline: boolean
  marks: RichMarks // 読む文字の装飾（点・番号を読む本文は rich-heads。行の頭の記号は字のまま見せる）
  newlineMarks?: boolean // 1 行でも字の改行を残し、↵ の印で見せる
  keepsPastedNewlines?: boolean // 1 行でも、貼り付けた改行を空白にせずに残す（newlineMarks の入力Formで、印にして見せる）
  maxLength?: number
  accepts?: (text: string) => boolean // 書き換えた本文（記号の形）を受け付けるか。受け付けなければ取り消す
  id?: string
  label: string
  className?: string
  style?: CSSProperties
  autoFocus?: boolean
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void
  onFocus?: () => void
  onBlur?: () => void
  onPointerDown?: (e: PointerEvent<HTMLDivElement>) => void
  data?: Readonly<Record<`data-${string}`, string>> // 見た目を分ける data- の属性
  placeholder?: string // 空のときに薄く出す字
  assists?: boolean // 入力補助パネルを受けるか
  disabled?: boolean // 書けなくする（contentEditable を切り、装飾・貼り付け・補助から挿す・元に戻すも何もしない。fieldset の disabled は効かないので、並べる側が渡す）
}) {
  const el = useRef<HTMLDivElement>(null)
  const colors = useTextColors()
  const marker = useMarkerColor()
  const emitted = useRef<string | null>(null) // 最後に描いた・渡した本文
  const chars = useRef<StyledChar[]>([])
  const before = useRef<Selection>({ start: 0, end: 0 }) // 書き換える前の範囲（超えて取り消すときに戻す）
  const composing = useRef(false) // 日本語の変換中
  const pending = useRef<{ at: number; style: Style } | null>(null) // 範囲を選ばずに付けた、次に書く字の装飾
  const steps = useRef<{ past: Snapshot[]; future: Snapshot[] }>({ past: [], future: [] })
  const change = useRef(onChange)
  change.current = onChange
  const compose = useRef(onCompose)
  compose.current = onCompose
  const kept = useRef<Selection | null>(null) // 焦点が外れたときの選び（補助から挿す所）
  const [key] = useState(newTextTargetKey)
  const [target, setTarget] = useState<TextTarget | null>(null)
  const assist = useTextAssist<HTMLDivElement>(
    assists ? target : null,
    {
      onFocus: () => onFocus?.(),
      onBlur: () => onBlur?.(),
    },
    disabled,
  )
  const refresh = useRef(assist.refresh)
  refresh.current = assist.refresh

  // 改行を ↵ の印で見せるか（1 行で newlineMarks のとき）
  const newlines = !multiline && newlineMarks
  // 字の並びを描き、範囲を選び直す
  const draw = (next: StyledChar[], sel: Selection | null) => {
    const root = el.current
    if (!root) return
    chars.current = next
    paint(root, next, newlines)
    if (sel && document.activeElement === root) select(root, sel)
  }

  // 字の並びを決めて、本文が変わっていれば渡す（履歴に積む）
  const commit = (next: StyledChar[], sel: Selection, before: Selection) => {
    const text = textOf(next, marks)
    if (text.length > maxLength || (text !== (emitted.current ?? "") && accepts?.(text) === false)) {
      draw(chars.current, before)
      return
    }
    const prev = emitted.current ?? ""
    const prevChars = chars.current
    draw(next, sel)
    if (text === prev) return
    const h = steps.current
    h.past = [...h.past.slice(-HISTORY_MAX + 1), { chars: prevChars, sel: before }]
    h.future = []
    emitted.current = text
    change.current(text)
  }

  const restore = (from: "past" | "future") => {
    if (disabled) return
    const h = steps.current
    const snap = h[from].at(-1)
    if (!snap) return
    const other = from === "past" ? "future" : "past"
    h[from] = h[from].slice(0, -1)
    h[other] = [...h[other], { chars: chars.current, sel: selectionOf(el.current) ?? snap.sel }]
    draw(snap.chars, snap.sel)
    emitted.current = textOf(snap.chars, marks)
    change.current(emitted.current)
  }

  // 外から value が変わったら描き直す（自分が渡した値なら描き直さない）。改行の見せ方が替わったら描き直す
  const marked = useRef(newlines)
  useLayoutEffect(() => {
    if (marked.current !== newlines) {
      marked.current = newlines
      if (value === emitted.current) draw(chars.current, selectionOf(el.current))
    }
    if (value === emitted.current) return
    emitted.current = value
    steps.current = { past: [], future: [] }
    pending.current = null
    draw(charsOf(value, marks), null)
  })

  useEffect(() => {
    if (!autoFocus || !el.current) return
    el.current.focus()
    select(el.current, { start: chars.current.length, end: chars.current.length })
  }, [autoFocus])

  // 入力Form の字を読み、範囲を選ばずに付けた装飾があれば、その所から書いた字に付ける（付けたかは dressed）。
  // 書いた字の終わりは、増えた字の数で決める（変換中のカーソルは、文節を選ぶと書いた字の途中や頭に来る）
  const read = (root: HTMLElement) => {
    const next = readChars(root, multiline)
    const sel = selectionOf(root) ?? { start: next.length, end: next.length }
    const p = pending.current
    const added = next.length - chars.current.length
    if (!p || added <= 0) return { chars: next, sel, dressed: false }
    const dress = (c: StyledChar, i: number) =>
      i >= p.at && i < p.at + added && c.ch !== "\n" ? { ...c, ...p.style } : c
    return { chars: next.map(dress), sel, dressed: true }
  }
  const sync = (before: Selection) => {
    const root = el.current
    if (!root) return
    const { chars: next, sel, dressed } = read(root)
    if (dressed) pending.current = null
    commit(next, sel, before)
  }

  // 選んでいる範囲を字 text に置き換える（範囲を選ばずに付けた装飾があればその装飾で、無ければ前の字の装飾を継ぐ）
  const replace = (text: string) => {
    if (disabled) return
    const sel = selectionOf(el.current)
    if (!sel) return
    const p = pending.current
    const s = p && p.at === sel.start && sel.start === sel.end ? p.style : styleAt(chars.current, sel.start)
    pending.current = null
    const at = sel.start + [...text].length
    commit(insertChars(chars.current, sel.start, sel.end, text, s), { start: at, end: at }, sel)
  }

  // 補助から字を挿す: 焦点が外れていれば、外れたときの選びに戻してから挿す。replaces は、前の字が replaces で終わるときだけ、それごと置き換える
  const insertRef = useRef((_text: string, _replaces?: string) => {})
  insertRef.current = (text, replaces) => {
    const root = el.current
    if (!root || disabled) return
    // 選びが分からなければ末尾に挿す
    const sel = (document.activeElement === root ? selectionOf(root) : kept.current) ?? {
      start: chars.current.length,
      end: chars.current.length,
    }
    root.focus()
    const head = textOf(chars.current.slice(0, sel.start), marks)
    const back = replaces && head.endsWith(replaces) ? [...replaces].length : 0
    select(root, { start: sel.start - back, end: sel.end })
    kept.current = null
    replace(text)
  }
  useLayoutEffect(() => {
    const root = el.current
    if (!root || !assists) return
    const t: TextTarget = {
      key,
      element: root,
      before: () => {
        const sel = (document.activeElement === root ? selectionOf(root) : kept.current) ?? {
          start: chars.current.length,
          end: chars.current.length,
        }
        return textOf(chars.current.slice(0, sel.start), marks)
      },
      insert: (text, replaces) => insertRef.current(text, replaces),
      caretRect: () => {
        const range = document.getSelection()?.rangeCount ? document.getSelection()?.getRangeAt(0) : undefined
        const r = range && root.contains(range.startContainer) ? range.getBoundingClientRect() : undefined
        if (r && (r.height > 0 || r.width > 0)) return r
        const box = root.getBoundingClientRect()
        return new DOMRect(box.left, box.top, 0, box.height)
      },
    }
    setTarget(t)
    // 書けない間は名乗らない（補助を開くキーを受けない）
    return disabled ? undefined : bindTextTarget(root, t)
  }, [key, assists, marks, disabled])

  useImperativeHandle(ref, () => ({
    textTarget: assists ? target : null,
    get element() {
      return el.current
    },
    decorate(d) {
      if (disabled) return
      const sel = selectionOf(el.current)
      if (!sel) return
      if (sel.start === sel.end) {
        const base = pending.current?.at === sel.start ? pending.current.style : styleAt(chars.current, sel.start)
        pending.current = { at: sel.start, style: styled(base, d) }
        return
      }
      commit(restyle(chars.current, sel.start, sel.end, d), sel, sel)
    },
  }))

  useEffect(() => {
    const root = el.current
    if (!root) return
    const onBeforeInput = (e: InputEvent) => {
      const sel = selectionOf(root)
      if (sel) before.current = sel
      if (pending.current && sel && pending.current.at !== sel.start) pending.current = null
      const type = e.inputType
      if (type === "insertParagraph" || type === "insertLineBreak") {
        e.preventDefault()
        if (multiline) replace("\n")
      } else if (type === "historyUndo" || type === "historyRedo") {
        e.preventDefault()
        restore(type === "historyUndo" ? "past" : "future")
      } else if (type.startsWith("format") || type === "insertFromDrop" || type === "insertFromPaste") {
        e.preventDefault()
      } else if (type === "insertText" && !e.isComposing && pending.current && e.data) {
        e.preventDefault()
        replace(e.data)
      }
    }
    const onInput = (e: Event) => {
      if (composing.current || (e as InputEvent).isComposing) {
        compose.current?.(textOf(read(root).chars, marks))
        return
      }
      sync(before.current)
      refresh.current()
    }
    const onCompositionStart = () => {
      const sel = selectionOf(root)
      if (sel) before.current = sel
      // 範囲を選んで書き換えるときは、replace と同じに、付けておいた装飾を使わない
      if (sel && (sel.start !== sel.end || pending.current?.at !== sel.start)) pending.current = null
      composing.current = true
    }
    const onCompositionEnd = () => {
      composing.current = false
      compose.current?.(NOT_COMPOSING)
      sync(before.current)
      refresh.current()
    }
    const onPaste = (e: ClipboardEvent) => {
      e.preventDefault()
      const text = (e.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n")
      replace(multiline || keepsPastedNewlines ? text : text.replace(/\n/g, " "))
    }
    root.addEventListener("beforeinput", onBeforeInput)
    root.addEventListener("input", onInput)
    root.addEventListener("compositionstart", onCompositionStart)
    root.addEventListener("compositionend", onCompositionEnd)
    // 改行を印で見せるときは、写す・切り取る字の印を改行にする
    const onCopy = (e: ClipboardEvent) => {
      const sel = newlines ? selectionOf(root) : null
      if (!sel || sel.start === sel.end) return
      e.preventDefault()
      e.clipboardData?.setData(
        "text/plain",
        chars.current
          .slice(sel.start, sel.end)
          .map(c => c.ch)
          .join(""),
      )
      if (e.type === "cut") replace("")
    }
    root.addEventListener("paste", onPaste)
    root.addEventListener("copy", onCopy)
    root.addEventListener("cut", onCopy)
    return () => {
      root.removeEventListener("copy", onCopy)
      root.removeEventListener("cut", onCopy)
      root.removeEventListener("beforeinput", onBeforeInput)
      root.removeEventListener("input", onInput)
      root.removeEventListener("compositionstart", onCompositionStart)
      root.removeEventListener("compositionend", onCompositionEnd)
      root.removeEventListener("paste", onPaste)
    }
  })

  return (
    <>
      {/* biome-ignore lint/a11y/useSemanticElements: 装飾を見たまま書くので、input・textarea ではなく contenteditable の textbox */}
      <div
        ref={el}
        id={id}
        role="textbox"
        tabIndex={0}
        aria-label={label}
        aria-multiline={multiline}
        aria-disabled={disabled}
        contentEditable={!disabled}
        suppressContentEditableWarning
        spellCheck={false}
        className={className === undefined ? styles.input : `${styles.input} ${className}`}
        data-placeholder={placeholder}
        style={{
          whiteSpace: multiline ? "pre-wrap" : "pre",
          ...(colors ? textColorVars(colors) : {}),
          ...(marker ? markerVars(marker) : {}),
          ...style,
        }}
        onKeyDown={e => {
          // 元に戻す・やり直しは自前の履歴で、修飾キー Mod（Mac は Cmd、ほかは Ctrl）と Z・Y で（描き直した字の並びはブラウザの履歴に無い）。
          // Mod でない側（Mac の Ctrl）と Z・Y は、ブラウザの取り消しを動かさないよう止めるだけ
          const z = e.key.toLowerCase() === "z"
          if ((e.ctrlKey || e.metaKey) && !e.altKey && (z || e.key.toLowerCase() === "y")) {
            e.preventDefault()
            if (modPressed(e)) restore(z && !e.shiftKey ? "past" : "future")
            return
          }
          if (assist.onKeyDown(e)) return
          onKeyDown?.(e)
        }}
        onFocus={assist.onFocus}
        onBlur={e => {
          kept.current = selectionOf(e.currentTarget) ?? kept.current
          assist.onBlur(e)
        }}
        onKeyUp={assist.onCaret}
        onPointerUp={assist.onCaret}
        onPointerDown={onPointerDown}
        {...data}
      />
      {assist.overlay}
    </>
  )
}

interface Snapshot {
  chars: StyledChar[]
  sel: Selection
}

// 字の並びを、装飾の続きごとの span にして描く（太字は data-bold、色は data-color。改行は字のまま、終わりの改行の後ろには br を置いて行を見せる）。
// marks なら、改行は書き換えられない ↵ の印（data-newline）にする（終わりの br も置かない）
function paint(root: HTMLElement, chars: readonly StyledChar[], marks: boolean) {
  root.replaceChildren()
  let span: HTMLSpanElement | null = null
  let last: Style | null = null
  for (const c of chars) {
    if (marks && c.ch === "\n") {
      const mark = document.createElement("span")
      mark.dataset.newline = "true"
      mark.contentEditable = "false"
      mark.textContent = NEWLINE_MARK
      mark.className = styles.newline ?? ""
      root.append(mark)
      span = null
      continue
    }
    if (!span || !last || last.bold !== c.bold || last.marker !== c.marker || last.color !== c.color) {
      span = document.createElement("span")
      if (c.bold) {
        span.dataset.bold = "true"
        span.style.fontWeight = "700"
      }
      if (c.marker) {
        span.dataset.marker = "true"
        span.style.backgroundImage = MARKER_BACKGROUND
      }
      if (c.color !== null) {
        span.dataset.color = c.color
        span.style.color = `var(${textColorVarName(c.color)}, inherit)`
      }
      root.append(span)
      last = { bold: c.bold, marker: c.marker, color: c.color }
    }
    span.append(c.ch)
  }
  for (const s of root.querySelectorAll("span")) s.normalize()
  if (!marks && chars.at(-1)?.ch === "\n") root.append(document.createElement("br"))
}

// 入力Form の字を読む（字の装飾は、囲む span の data-bold・data-marker・data-color）。描き直す前にブラウザが入れた br と div・p も、複数行なら改行として読む。
// 全体を読むなら（tail）、終わりの br はブラウザが行を見せるために置くものなので読まない
function readChars(root: Node, multiline: boolean, tail = true): StyledChar[] {
  const out: StyledChar[] = []
  const newline = () => out.push({ ch: "\n", bold: false, marker: false, color: null })
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let last: Node | null = null
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    last = n
    if (n instanceof HTMLElement) {
      if (n.dataset.newline === "true") newline()
      if (!multiline) continue
      if (n.tagName === "BR") newline()
      else if ((n.tagName === "DIV" || n.tagName === "P") && out.length > 0 && out.at(-1)?.ch !== "\n") newline()
      continue
    }
    if ((n as Text).parentElement?.closest("[data-newline]")) continue
    const span = (n as Text).parentElement?.closest("span")
    const inside = span && root.contains(span) ? span : null
    const style: Style = {
      bold: inside?.dataset.bold === "true",
      marker: inside?.dataset.marker === "true",
      color: inside?.dataset.color ?? null,
    }
    for (const ch of (n as Text).data)
      out.push({ ch, ...(ch === "\n" ? { bold: false, marker: false, color: null } : style) })
  }
  if (tail && multiline && last instanceof HTMLElement && last.tagName === "BR") out.pop()
  return out
}

// DOM の所（ノードとその中の位置）を、平文の位置（その所より前の字の数。readChars と同じ読み方）にする
function offsetOf(root: HTMLElement, node: Node, offset: number): number {
  const r = document.createRange()
  r.setStart(root, 0)
  r.setEnd(node, offset)
  return readChars(r.cloneContents(), root.getAttribute("aria-multiline") === "true", false).length
}

function selectionOf(root: HTMLElement | null): Selection | null {
  const s = root ? document.getSelection() : null
  if (!root || !s || s.rangeCount === 0) return null
  const r = s.getRangeAt(0)
  if (!root.contains(r.startContainer) || !root.contains(r.endContainer)) return null
  const start = offsetOf(root, r.startContainer, r.startOffset)
  const end = offsetOf(root, r.endContainer, r.endOffset)
  return { start: Math.min(start, end), end: Math.max(start, end) }
}

// 平文の位置を DOM の所にする（区切りの境目では前の区切りの終わり。前の装飾で書き続けられるように）。
// ↵ の印は readChars と同じく 1 字と数え、その前か後ろ（印の外）にする
function pointOf(root: HTMLElement, at: number): { node: Node; offset: number } {
  let left = at
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n instanceof HTMLElement) {
      if (n.dataset.newline !== "true") continue
      const parent = n.parentNode as Node
      const i = [...parent.childNodes].indexOf(n)
      if (left === 0) return { node: parent, offset: i }
      left -= 1
      if (left === 0) return { node: parent, offset: i + 1 }
      continue
    }
    const t = n as Text
    if (t.parentElement?.closest("[data-newline]")) continue
    const cps = [...t.data]
    if (left <= cps.length) return { node: t, offset: cps.slice(0, left).join("").length }
    left -= cps.length
  }
  return { node: root, offset: root.childNodes.length }
}

function select(root: HTMLElement, sel: Selection) {
  const s = document.getSelection()
  if (!s) return
  const a = pointOf(root, sel.start)
  const b = pointOf(root, sel.end)
  const r = document.createRange()
  r.setStart(a.node, a.offset)
  r.setEnd(b.node, b.offset)
  s.removeAllRanges()
  s.addRange(r)
}
