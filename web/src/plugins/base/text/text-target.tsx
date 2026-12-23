// 入力補助パネル（絵文字のパネル・: の入力サジェストなど）から見た入力Form の扱い（選びの範囲の書き換え、書く所の位置）。入力Form の名乗りと焦点は focus.ts、補助のポップオーバーの名乗りは utils/text-assist-area.tsx

// 選びの範囲（字の位置。input・textarea は UTF-16 の位置）
export interface FieldRange {
  start: number
  end: number
}

// 前の字 before が replaces で終わるなら、置き換える範囲を前へ広げる（終わらなければ range のまま）
export function widenedBy(range: FieldRange, before: string, replaces: string | undefined): FieldRange {
  if (!replaces || !before.endsWith(replaces)) return range
  return { start: range.start - replaces.length, end: range.end }
}

// input・textarea の範囲 range を字 text に置き換える（焦点を戻す）。ブラウザの元に戻すに積み、input の知らせも起こすため、
// 外の挙動（document.execCommand の insertText）に頼る所はここだけにする。使えないときは、要素の型の value の setter で値を書いて（React が書き換えを知る）、input の知らせを起こす
export function insertIntoField(el: HTMLInputElement | HTMLTextAreaElement, range: FieldRange, text: string) {
  el.focus()
  el.setSelectionRange(range.start, range.end)
  if (typeof document.execCommand === "function" && document.execCommand("insertText", false, text)) return
  const next = el.value.slice(0, range.start) + text + el.value.slice(range.end)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")?.set?.call(el, next)
  const at = range.start + text.length
  el.setSelectionRange(at, at)
  el.dispatchEvent(new Event("input", { bubbles: true }))
}

// input・textarea の位置 at の書く所の、画面の上の位置（写しの要素に同じ字を並べて測る）
export function fieldCaretRect(el: HTMLInputElement | HTMLTextAreaElement, at: number): DOMRect {
  const box = el.getBoundingClientRect()
  const style = getComputedStyle(el)
  const mirror = document.createElement("div")
  for (const p of MIRRORED) mirror.style.setProperty(p, style.getPropertyValue(p))
  mirror.style.position = "fixed"
  mirror.style.visibility = "hidden"
  mirror.style.left = `${box.left}px`
  mirror.style.top = `${box.top}px`
  mirror.style.whiteSpace = el instanceof HTMLTextAreaElement ? "pre-wrap" : "pre"
  mirror.style.overflow = "hidden"
  mirror.textContent = el.value.slice(0, at)
  const mark = document.createElement("span")
  mark.textContent = "​"
  mirror.append(mark)
  document.body.append(mirror)
  const r = mark.getBoundingClientRect()
  mirror.remove()
  const x = Math.min(Math.max(r.left - el.scrollLeft, box.left), box.right)
  const y = Math.min(Math.max(r.top - el.scrollTop, box.top), box.bottom - r.height)
  return new DOMRect(x, y, 0, r.height)
}

// 写しの要素に移す見た目（字の並びと箱の大きさを決める物）
const MIRRORED = [
  "box-sizing",
  "width",
  "height",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "border-top-width",
  "border-right-width",
  "border-bottom-width",
  "border-left-width",
  "border-style",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "letter-spacing",
  "line-height",
  "text-indent",
  "text-transform",
  "word-spacing",
  "tab-size",
  "overflow-wrap",
  "word-break",
] as const
