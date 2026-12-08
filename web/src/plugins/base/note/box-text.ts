// 鳥の道具で四角で囲んだ所の字: ビューの中で、四角に真ん中が入る字と、四角にかかる入力Form（字を書く物だけ）の値を、画面の上から下の順に集める。
// 行が変われば改行で分ける。見えない字（visibility・opacity で隠した物と、物を囲む Revealable（中のスクロールなど）の外）は拾わない。
// スタンドのレイヤーの中と iframe の中（別の文書）も拾わない。長さには上限がある
import type { ScreenBox } from "../stand/anchors"
import { inStandLayer } from "../stand/layer"
import { revealablesAround } from "../stand/revealable"

// 集める字の上限（字の数）
export const BOX_TEXT_MAX = 2000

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

// 要素 el が見えている所（ビュー view の中で el を囲む Revealable の重なり。囲む物が無ければ四角 box のまま）と box の重なり。el が見えなければ null
function seenBox(el: Element, view: Element, box: ScreenBox): ScreenBox | null {
  if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return null
  let seen = box
  for (const at of revealablesAround(el, view)) {
    const r = at.getBoundingClientRect()
    seen = {
      left: Math.max(seen.left, r.left),
      top: Math.max(seen.top, r.top),
      right: Math.min(seen.right, r.right),
      bottom: Math.min(seen.bottom, r.bottom),
    }
  }
  return seen.left < seen.right && seen.top < seen.bottom ? seen : null
}

// 字の要素 node のうち、四角 box に真ん中が入る字のまとまり（行ごと）
function piecesOfText(node: Text, box: ScreenBox): Piece[] {
  const range = node.ownerDocument.createRange()
  range.selectNodeContents(node)
  if (![...range.getClientRects()].some(r => hits(r, box))) return []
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
    acceptNode: n => (n instanceof Element && inStandLayer(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  })
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n instanceof Text) {
      // 書く所（textarea）の中の字は、値として拾う
      const parent = n.parentElement
      if (n.data.trim() === "" || !parent || parent instanceof HTMLTextAreaElement) continue
      const seen = seenBox(parent, view, box)
      if (seen) pieces.push(...piecesOfText(n, seen))
      continue
    }
    const value = n instanceof Element ? inputValueOf(n) : null
    if (value === null || value.trim() === "") continue
    const el = n as Element
    const seen = seenBox(el, view, box)
    const r = el.getBoundingClientRect()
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
  const joined = lines.filter(l => l !== "").join("\n")
  return joined.length > BOX_TEXT_MAX ? `${joined.slice(0, BOX_TEXT_MAX)}…` : joined
}

// 囲んだ字 text を、伝言の本文の書き始めにする引用（字が無ければ空）
export const quoteOf = (text: string): string =>
  text === ""
    ? ""
    : `${text
        .split("\n")
        .map(line => `> ${line}`)
        .join("\n")}\n\n`
