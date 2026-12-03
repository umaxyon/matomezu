// HTML のページの文書を描く枠（iframe）の中身を、親が組む。枠は sandbox で allow-same-origin だけを許し（スクリプトは動かない）、最初の文書は CSP の meta だけにして、
// 外から物を読み込ませない（画像は data: だけ、字は matomezu の字のファイルだけ）。読み込んだら、親が原文を読んだ木（base の parseHtml。描かない物はそこで落としてある）から
// 枠の文書に要素を組む。字のノードごとに読んだ木の字のノードを覚え、字の所（原文の位置）と描いた字を行き来する（鳥の道具の字・スタンド・検索の当たり）
import type { HtmlDocument, HtmlNode, HtmlText } from "../../../base"

// 字のファイルの @font-face（host-client/fonts.ts と同じ所。画面の文書の場所から引く）
export const fontsHref = (): string => new URL("fonts/noto-sans-jp.css", document.baseURI).href

// 枠に最初に読ませる文書（srcdoc）。CSP で、外の物も同じオリジンの物も読まない（AI の CSS の @import・@font-face・url() も止まる）。
// 読むのは、字のファイル fonts の @font-face と、その横の字のファイルだけ。画像は data: だけ
export function frameSrcdoc(fonts: string): string {
  const dir = new URL(".", fonts).href
  const csp = `default-src 'none'; style-src 'unsafe-inline' ${fonts}; img-src data:; font-src ${dir}; base-uri 'none'; form-action 'none'`
  return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${csp}"></head><body></body></html>`
}

// 枠の文書の土台の見た目: matomezu の字。背景は透かし、紙の色は親が塗る（AI の CSS が後ろで変えられる）。
// リンク・画像を引いても、HTML のドラッグを始めない（AI の CSS では変えられない）
const BASE_STYLE =
  "html { font-family: 'Noto Sans JP', sans-serif; background: transparent; color: #222 } * { -webkit-user-drag: none !important }"

const NAMESPACE_URI = {
  html: "http://www.w3.org/1999/xhtml",
  svg: "http://www.w3.org/2000/svg",
  math: "http://www.w3.org/1998/Math/MathML",
} as const

// 描いた字のノード 1 つ: 枠の文書の字のノードと、読んだ木の字のノード（見える字か: head・style・title の中でない）
export interface DrawnText {
  node: Text
  source: HtmlText
  visible: boolean
}

// 文書ごとの、前に head に組んだ物（組み直すときに外す。CSP の meta と、ほかの物が入れた物は残す）
const headDrawn = new WeakMap<Document, readonly Node[]>()

// 枠の文書 doc に、読んだ木 tree を組む（前に組んだ物は替える。字は fonts の @font-face から読む）。描いた字のノードを文書の順に返す
export function drawInto(doc: Document, tree: HtmlDocument, fonts: string): DrawnText[] {
  const texts: DrawnText[] = []
  const html = doc.documentElement
  const head = doc.head
  const body = doc.body
  for (const el of [html, body]) for (const name of el.getAttributeNames()) el.removeAttribute(name)
  for (const n of headDrawn.get(doc) ?? []) n.parentNode?.removeChild(n)
  body.replaceChildren()
  const style = doc.createElement("style")
  style.textContent = BASE_STYLE
  const link = doc.createElement("link")
  link.rel = "stylesheet"
  link.href = fonts
  const before = new Set(head.childNodes)
  head.append(style, link)
  setAttributes(html, tree.htmlAttributes)
  setAttributes(body, tree.bodyAttributes)
  const build = (parent: Node, nodes: readonly HtmlNode[], visible: boolean) => {
    for (const n of nodes) {
      if (n.kind === "text") {
        const node = doc.createTextNode(n.value)
        texts.push({ node, source: n, visible })
        parent.appendChild(node)
        continue
      }
      const el = doc.createElementNS(NAMESPACE_URI[n.namespace], n.name)
      setAttributes(el, n.attributes)
      parent.appendChild(el)
      build(el, n.children, visible && n.name !== "style" && n.name !== "title")
    }
  }
  build(head, tree.head, false)
  headDrawn.set(
    doc,
    [...head.childNodes].filter(n => !before.has(n)),
  )
  build(body, tree.body, true)
  return texts
}

function setAttributes(el: Element, attributes: HtmlDocument["htmlAttributes"]) {
  for (const a of attributes) {
    try {
      if (a.namespace) el.setAttributeNS(a.namespace, a.name, a.value)
      else el.setAttribute(a.name, a.value)
    } catch {
      // ブラウザが受け付けない名前の属性は描かない
    }
  }
}

// 字のノード t の i 字目の、原文の中の始まりと終わり（実体参照の字は、参照の全体）
const charStart = (t: HtmlText, i: number): number => t.at[i] ?? t.range.end
function charEnd(t: HtmlText, i: number): number {
  const start = charStart(t, i)
  for (let k = i + 1; k < t.at.length; k++) if (charStart(t, k) > start) return charStart(t, k)
  return t.range.end
}

// 原文の範囲 [start, end) の字を描いた所（字のノードごとに 1 つの Range。見える字だけ）
export function rangesOfSource(doc: Document, texts: readonly DrawnText[], start: number, end: number): Range[] {
  const ranges: Range[] = []
  for (const { node, source, visible } of texts) {
    if (!visible || source.range.end <= start || source.range.start >= end) continue
    let from = -1
    let to = -1
    for (let i = 0; i < source.value.length; i++) {
      if (charStart(source, i) >= start && charEnd(source, i) <= end) {
        if (from < 0) from = i
        to = i + 1
      }
    }
    if (from < 0) continue
    const range = doc.createRange()
    range.setStart(node, from)
    range.setEnd(node, to)
    ranges.push(range)
  }
  return ranges
}

// 枠の中の Range の字の、原文の範囲（描いた字に当たらなければ null）
export function sourceOfRange(texts: readonly DrawnText[], range: Range): { start: number; end: number } | null {
  let start = Number.POSITIVE_INFINITY
  let end = Number.NEGATIVE_INFINITY
  for (const { node, source, visible } of texts) {
    if (!visible || !range.intersectsNode(node)) continue
    const from = node === range.startContainer ? range.startOffset : 0
    const to = node === range.endContainer ? range.endOffset : node.data.length
    if (from >= to) continue
    start = Math.min(start, charStart(source, from))
    end = Math.max(end, charEnd(source, to - 1))
  }
  return start < end ? { start, end } : null
}

// 見える字の位置の範囲 [start, end)（検索の当たり。base の visibleTextOf と同じ並び）の字を描いた所
export function rangesOfVisible(doc: Document, texts: readonly DrawnText[], start: number, end: number): Range[] {
  const ranges: Range[] = []
  let at = 0
  for (const { node, visible } of texts) {
    if (!visible) continue
    const length = node.data.length
    const from = Math.max(start, at)
    const to = Math.min(end, at + length)
    if (from < to) {
      const range = doc.createRange()
      range.setStart(node, from - at)
      range.setEnd(node, to - at)
      ranges.push(range)
    }
    at += length
    if (at >= end) break
  }
  return ranges
}
