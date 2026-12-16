// スクリプトを禁止した枠では、親が付けたリスナーにも出来事が届かないブラウザがある。
// そのときだけ枠を透かして親の紙で操作を受ける。キー・右クリック・ホイールはそのままステージに届く。
// リンクと字の選択は、紙の上の位置から枠の中の要素と字の位置を引く。
import { iframeScale } from "../../../base/ui"

export function receivesEvents(doc: Document): boolean {
  let received = false
  const mark = () => {
    received = true
  }
  doc.addEventListener("matomezu-probe", mark)
  doc.dispatchEvent(new Event("matomezu-probe"))
  doc.removeEventListener("matomezu-probe", mark)
  return received
}

// WebKit の古い版では、同じ位置を Range で得る
function caret(doc: Document, x: number, y: number) {
  if (doc.caretPositionFromPoint) {
    const at = doc.caretPositionFromPoint(x, y)
    return at && { node: at.offsetNode, offset: at.offset }
  }
  const range = doc.caretRangeFromPoint(x, y)
  return range && { node: range.startContainer, offset: range.startOffset }
}

export function receiveOnPaper(
  frame: HTMLIFrameElement,
  doc: Document,
  linkOf: (node: Node) => Element | null,
  open: (link: Element) => void,
) {
  const paper = frame.parentElement
  if (!paper) return null
  const point = (e: MouseEvent) => {
    const r = frame.getBoundingClientRect()
    const scale = iframeScale(frame)
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale }
  }
  const linkAt = (x: number, y: number) => {
    const el = doc.elementFromPoint(x, y)
    return el && linkOf(el)
  }
  let drag: { id: number; link: Element | null; from: ReturnType<typeof caret> } | null = null
  // 鳥ツールがビューで押し始めを受け取って伝わるのを止める前に、選択を始める
  const down = (e: PointerEvent) => {
    if (e.target !== paper || e.button !== 0 || !e.isPrimary) return
    const { x, y } = point(e)
    const from = caret(doc, x, y)
    drag = { id: e.pointerId, link: linkAt(x, y), from }
    doc.getSelection()?.removeAllRanges()
    paper.setPointerCapture(e.pointerId)
  }
  const move = (e: PointerEvent) => {
    const { x, y } = point(e)
    if (!drag) {
      paper.style.cursor = linkAt(x, y) ? "pointer" : ""
      return
    }
    if (e.pointerId !== drag.id || !drag.from) return
    const to = caret(doc, x, y)
    if (to) doc.getSelection()?.setBaseAndExtent(drag.from.node, drag.from.offset, to.node, to.offset)
  }
  const up = (e: PointerEvent) => {
    if (drag?.id !== e.pointerId) return
    const { link } = drag
    drag = null
    const { x, y } = point(e)
    if (link && link === linkAt(x, y) && doc.getSelection()?.isCollapsed) open(link)
  }
  const cancel = () => {
    drag = null
  }
  // 枠を pointer-events: none にするだけだと WebKit は contextmenu を枠の中に送る
  paper.setAttribute("data-receive-on-paper", "")
  frame.tabIndex = -1
  window.addEventListener("pointerdown", down, true)
  paper.addEventListener("pointermove", move)
  paper.addEventListener("pointerup", up)
  paper.addEventListener("lostpointercapture", cancel)
  return () => {
    window.removeEventListener("pointerdown", down, true)
    paper.removeEventListener("pointermove", move)
    paper.removeEventListener("pointerup", up)
    paper.removeEventListener("lostpointercapture", cancel)
    paper.removeAttribute("data-receive-on-paper")
    frame.removeAttribute("tabindex")
    paper.style.cursor = ""
  }
}
