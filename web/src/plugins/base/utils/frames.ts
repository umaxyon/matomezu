// ステージの中の枠（iframe。HTML のページの文書など、同じオリジンの別の文書を描く所）: 枠の中の物を、ステージの物と同じに扱うための所。
// 枠の中の要素・Range の画面の位置は、枠の要素の位置と倍率で、いちばん外の窓の位置にする（screenRect）。要素を囲む物は、枠の文書の外（枠の要素の側）まで探す（closestOut）。
// 枠の中の物は別の窓の物なので、instanceof では見分けない（nodeType で見る）。
// 枠を描くビューは、文書を組んだら知らせる（addStageFrame）。ステージの中で押したのを受ける物（鳥の道具など）は、知らせた枠の文書でも受ける（onStageFrames）。
// 枠の中で押したキー・右クリックは、枠の要素で起きたことにして、ステージへ渡す（forwardFrameEvents。キーバインド・右クリックのメニューが効く）

// node が要素か（どの窓の物でも）
const isElementNode = (node: unknown): node is Element =>
  typeof node === "object" && node !== null && (node as Node).nodeType === 1

// node（イベントの target など）を含む、いちばん近い要素（字のノードなら親。要素でなければ null）
export function elementOf(node: EventTarget | Node | null): Element | null {
  if (!node || typeof (node as Node).nodeType !== "number") return null
  return isElementNode(node) ? node : (node as Node).parentElement
}

// 文書 doc を描いている枠の要素（いちばん外の文書なら null）
export function frameOf(doc: Document): Element | null {
  try {
    return doc.defaultView?.frameElement ?? null
  } catch {
    return null
  }
}

// node から外へ、selector に合う一番近い要素（枠の文書の根まで来たら、枠の要素から続けて探す）
export function closestOut(node: Node | null, selector: string): Element | null {
  for (let el = node ? elementOf(node) : null; el; ) {
    const found = el.closest(selector)
    if (found) return found
    el = frameOf(el.ownerDocument)
  }
  return null
}

// 画面の四角（いちばん外の窓の位置）
export interface ScreenRect {
  left: number
  top: number
  width: number
  height: number
}

// 要素か Range の、いちばん外の窓の中の四角（枠の中の物なら、枠の位置と倍率で移す）
export function screenRect(box: Element | Range): ScreenRect {
  const own = box.getBoundingClientRect()
  let r: ScreenRect = { left: own.left, top: own.top, width: own.width, height: own.height }
  const doc =
    "ownerDocument" in box && box.ownerDocument ? box.ownerDocument : (box as Range).startContainer.ownerDocument
  for (let at = doc ? frameOf(doc) : null; at; at = frameOf(at.ownerDocument)) {
    const frame = at.getBoundingClientRect()
    const inner = (at as HTMLIFrameElement).contentWindow?.innerWidth ?? 0
    const scale = inner > 0 ? frame.width / inner : 1
    r = {
      left: frame.left + r.left * scale,
      top: frame.top + r.top * scale,
      width: r.width * scale,
      height: r.height * scale,
    }
  }
  return r
}

// 知らせた枠と、知らせを待つ物
const frames = new Set<HTMLIFrameElement>()
const watchers = new Set<(frame: HTMLIFrameElement) => void>()

// 枠 frame の文書を組んだ（組み直した）と知らせる。返した関数で外す
export function addStageFrame(frame: HTMLIFrameElement): () => void {
  frames.add(frame)
  for (const w of watchers) w(frame)
  return () => {
    frames.delete(frame)
  }
}

// ステージのビュー view の中の、知らせた枠の文書ごとに attach を行う（あとから知らせた枠にも。同じ文書には 1 回）。attach が返した関数は、外すときに呼ぶ
export function onStageFrames(view: Element, attach: (doc: Document) => () => void): () => void {
  const attached = new Map<Document, () => void>()
  const add = (frame: HTMLIFrameElement) => {
    const doc = frame.contentDocument
    if (!doc || attached.has(doc) || !view.contains(frame)) return
    attached.set(doc, attach(doc))
  }
  for (const f of frames) add(f)
  watchers.add(add)
  return () => {
    watchers.delete(add)
    for (const detach of attached.values()) detach()
  }
}

// 枠 frame の文書で押したキーと右クリックを、枠の要素で起きたことにしてステージへ渡す（右クリックの位置は、いちばん外の窓の位置にする）。返した関数で外す
export function forwardFrameEvents(frame: HTMLIFrameElement): () => void {
  const doc = frame.contentDocument
  if (!doc) return () => {}
  const onKey = (e: KeyboardEvent) => {
    const again = new KeyboardEvent(e.type, {
      key: e.key,
      code: e.code,
      location: e.location,
      repeat: e.repeat,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      bubbles: true,
      cancelable: true,
    })
    if (!frame.dispatchEvent(again)) e.preventDefault()
  }
  const onMenu = (e: MouseEvent) => {
    const frameRect = frame.getBoundingClientRect()
    const inner = frame.contentWindow?.innerWidth ?? 0
    const scale = inner > 0 ? frameRect.width / inner : 1
    const again = new MouseEvent("contextmenu", {
      clientX: frameRect.left + e.clientX * scale,
      clientY: frameRect.top + e.clientY * scale,
      screenX: e.screenX,
      screenY: e.screenY,
      button: e.button,
      buttons: e.buttons,
      ctrlKey: e.ctrlKey,
      shiftKey: e.shiftKey,
      altKey: e.altKey,
      metaKey: e.metaKey,
      bubbles: true,
      cancelable: true,
    })
    if (!frame.dispatchEvent(again)) e.preventDefault()
  }
  doc.addEventListener("keydown", onKey)
  doc.addEventListener("keyup", onKey)
  doc.addEventListener("contextmenu", onMenu)
  return () => {
    doc.removeEventListener("keydown", onKey)
    doc.removeEventListener("keyup", onKey)
    doc.removeEventListener("contextmenu", onMenu)
  }
}
