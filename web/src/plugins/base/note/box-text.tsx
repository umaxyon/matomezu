// 鳥ツールで四角で囲んだ所の字: ビューの中で、四角に真ん中が入る字と、四角にかかる入力Form（字を書く物だけ）の値を、画面の上から下の順に集める。
// 行が変われば改行で分ける。見えない字（visibility・opacity で隠した物、物を囲むはみ出しを切る要素・Revealable（中のスクロールなど）の外、
// inert の中（重なった下に隠れたペインなど））は拾わない。
// スタンドのレイヤーの中と iframe の中（別の文書）も拾わない。長さは、引用にするときに上限で切る（quoteOf）
import { inStandLayer } from "../stand/layer"
import { seenBoxIn } from "../stand/seen-box"
import type { ScreenBox } from "../utils/screen-box"
import { NOTE_QUOTE_MAX } from "./length"

// 値を拾う入力Form（字を書く物だけ。password などは拾わない）
const TEXT_INPUTS = new Set(["text", "search", "url", "email", "tel", "number"])

const hits = (r: DOMRect, box: ScreenBox) =>
  r.width + r.height > 0 && r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top
const centerIn = (r: DOMRect, box: ScreenBox) => {
  const x = r.left + r.width / 2
  const y = r.top + r.height / 2
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
}

interface Piece {
  text: string
  top: number
  left: number
}

// 要素 el の、四角 box の中で見えている所（visibility・opacity で隠れず、囲む物で切られずに見える所。own なら el 自身が中の字を切る所も重ねる。
// 見えなければ null）
const seenPartOf = (el: Element, view: Element, box: ScreenBox, own = false): ScreenBox | null =>
  el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    ? seenBoxIn(el, view, { own, within: box })
    : null

// 字の要素 node が四角 box にかかるか
function textHits(node: Text, box: ScreenBox): boolean {
  const range = node.ownerDocument.createRange()
  range.selectNodeContents(node)
  return [...range.getClientRects()].some(r => hits(r, box))
}

// 字の要素 node のうち、四角 box に真ん中が入る字のまとまり（行ごと）
function piecesOfText(node: Text, box: ScreenBox): Piece[] {
  if (!textHits(node, box)) return []
  const range = node.ownerDocument.createRange()
  const pieces: Piece[] = []
  const text = node.data
  for (let i = 0; i < text.length; i++) {
    range.setStart(node, i)
    range.setEnd(node, i + 1)
    const r = range.getBoundingClientRect()
    if (!centerIn(r, box)) continue
    const last = pieces.at(-1)
    if (last && Math.abs(last.top - r.top) < r.height / 2) last.text += text[i]
    else pieces.push({ text: text[i] ?? "", top: r.top, left: r.left })
  }
  return pieces
}

// 入力Form el の、囲んだ字として拾う値（字を書く入力Formでなければ null）
export function inputValueOf(el: Element): string | null {
  if (el instanceof HTMLTextAreaElement) return el.value
  if (el instanceof HTMLInputElement && TEXT_INPUTS.has(el.type)) return el.value
  return null
}

// ビュー view の中で、四角 box で囲んだ字（無ければ空）
export function textInBox(view: Element, box: ScreenBox): string {
  const pieces: Piece[] = []
  const walker = view.ownerDocument.createTreeWalker(view, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: n =>
      n instanceof Element && (inStandLayer(n) || n.hasAttribute("inert"))
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  })
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n instanceof Text) {
      // 書く所（textarea）の中の字は、値として拾う
      const parent = n.parentElement
      if (n.data.trim() === "" || !parent || parent instanceof HTMLTextAreaElement || !textHits(n, box)) continue
      const seen = seenPartOf(parent, view, box, true)
      if (seen) pieces.push(...piecesOfText(n, seen))
      continue
    }
    const value = n instanceof Element ? inputValueOf(n) : null
    if (value === null || value.trim() === "") continue
    const el = n as Element
    const r = el.getBoundingClientRect()
    const seen = hits(r, box) ? seenPartOf(el, view, box) : null
    if (seen && hits(r, seen)) pieces.push({ text: value, top: r.top, left: r.left })
  }
  pieces.sort((a, b) => (Math.abs(a.top - b.top) < 4 ? a.left - b.left : a.top - b.top))
  const lines: string[] = []
  let lastTop: number | undefined
  for (const p of pieces) {
    const same = lastTop !== undefined && Math.abs(p.top - lastTop) < 4
    if (same && lines.length > 0) lines[lines.length - 1] += ` ${p.text.trim()}`
    else lines.push(p.text.trim())
    lastTop = p.top
  }
  return lines.filter(l => l !== "").join("\n")
}

// 引用のあとに置く空の行
const QUOTE_END = "\n\n"
const CUT = "…"

// 囲んだ字 text を、伝言の本文の書き始めにする引用（字が無ければ空）。NOTE_QUOTE_MAX を超える分は切って「…」を付ける
export function quoteOf(text: string): string {
  if (text === "") return ""
  const quoted = text
    .split("\n")
    .map(line => `> ${line}`)
    .join("\n")
  if (quoted.length + QUOTE_END.length <= NOTE_QUOTE_MAX) return quoted + QUOTE_END
  const kept = quoted
    .slice(0, NOTE_QUOTE_MAX - CUT.length - QUOTE_END.length)
    .replace(/[\uD800-\uDBFF]$/, "") // 2 つで 1 字の物（絵文字など）の途中
    .replace(/\n(> ?)?$/, "") // 字の無い行
  return kept + CUT + QUOTE_END
}
