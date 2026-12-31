// ステージの中の iframe（HTML のページの文書など、同じオリジンの別の文書を描く所）: iframe の中の物を、ステージの物と同じに扱うための所。
// iframe の中の要素・Range の画面の位置は、iframe の要素の位置と倍率で、いちばん外の窓の位置にする（screenRect）。要素を囲む物は、iframe の文書の外（iframe の要素の側）まで探す（closestOut）。
// iframe の中の物は別の窓の物なので、instanceof では見分けない（nodeType で見る）。
// iframe を描くビューは、文書を組んだら知らせる（addStageIframe）。知らせた iframe の中で押したキー・右クリック・右ボタンの押し続け
// （押す・押している間の動き・離す）・Ctrl+ホイールは、iframe の要素で起きたことにしてステージへ渡す（キーバインド・右クリックのメニュー・長押しの右プレスメニュー・拡大縮小が効く。枠の中で使うキーは渡さない: keptInFrame）。ステージの中で押したのを受ける物（鳥ツールなど）は、知らせた iframe の文書でも受ける（onStageIframes）。
// 外を押したら閉じる物が、知らせた iframe の中の押しでも閉じるには onPressAnywhere で受ける（iframe の中の押しは外の文書へ届かないため）

import { pressedKey } from "../../../core/keys"
import { takesPress, textFieldOf } from "../../../ui/editable"
import { isMac } from "../../../ui/keys"

// node が要素か（どの窓の物でも）
const isElementNode = (node: unknown): node is Element =>
  typeof node === "object" && node !== null && (node as Node).nodeType === 1

// node（イベントの target など）を含む、いちばん近い要素（字のノードなら親。要素でなければ null）
export function elementOf(node: EventTarget | Node | null): Element | null {
  if (!node || typeof (node as Node).nodeType !== "number") return null
  return isElementNode(node) ? node : (node as Node).parentElement
}

// 文書 doc を描いている iframe の要素（いちばん外の文書なら null）
export function iframeOf(doc: Document): Element | null {
  try {
    return doc.defaultView?.frameElement ?? null
  } catch {
    return null
  }
}

// node から外へ、selector に合う一番近い要素（iframe の文書の根まで来たら、iframe の要素から続けて探す）
export function closestOut(node: Node | null, selector: string): Element | null {
  for (let el = node ? elementOf(node) : null; el; ) {
    const found = el.closest(selector)
    if (found) return found
    el = iframeOf(el.ownerDocument)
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

// iframe の倍率（iframe の中の 1px が、iframe の外の何 px か）
export function iframeScale(frame: Element): number {
  const inner = (frame as HTMLIFrameElement).contentWindow?.innerWidth ?? 0
  return inner > 0 ? frame.getBoundingClientRect().width / inner : 1
}

// 要素か Range の、いちばん外の窓の中の四角（iframe の中の物なら、iframe の位置と倍率で移す）
export function screenRect(box: Element | Range): ScreenRect {
  const own = box.getBoundingClientRect()
  let r: ScreenRect = { left: own.left, top: own.top, width: own.width, height: own.height }
  const doc =
    "ownerDocument" in box && box.ownerDocument ? box.ownerDocument : (box as Range).startContainer.ownerDocument
  for (let at = doc ? iframeOf(doc) : null; at; at = iframeOf(at.ownerDocument)) {
    const frame = at.getBoundingClientRect()
    const scale = iframeScale(at)
    r = {
      left: frame.left + r.left * scale,
      top: frame.top + r.top * scale,
      width: r.width * scale,
      height: r.height * scale,
    }
  }
  return r
}

// 知らせた iframe と、知らせを待つ物（iframe を知らせたときと、その文書が外れたとき）
const iframes = new Set<HTMLIFrameElement>()
const watchers = new Set<{ added: (frame: HTMLIFrameElement) => void; removed: (doc: Document) => void }>()

// iframe frame の文書を組んだと知らせ、その文書で押したキーと右クリックをステージへ渡す。返した関数で外す
export function addStageIframe(frame: HTMLIFrameElement): () => void {
  const doc = frame.contentDocument // 外すときには、もう読めないことがある
  iframes.add(frame)
  for (const w of watchers) w.added(frame)
  const stopForward = forwardEvents(frame)
  return () => {
    iframes.delete(frame)
    if (doc) for (const w of watchers) w.removed(doc)
    stopForward()
  }
}

// ステージのビュー view の中の、知らせた iframe の文書ごとに attach を行う（あとから知らせた iframe にも。同じ文書には 1 回）。attach が返した関数は、その文書が外れたときか、返した関数で外すときに呼ぶ
export function onStageIframes(view: Element, attach: (doc: Document) => () => void): () => void {
  return eachIframeDoc(frame => view.contains(frame), attach)
}

// 外の文書と、知らせたどの iframe の文書（あとから知らせた物にも）でも、押し始め（pointerdown）を捕まえる段で受ける。
// 外を押したら閉じる物（右クリックのメニューなど）が、HTML のページの中の押しでも閉じるため。返した関数で外す
export function onPressAnywhere(listener: (e: PointerEvent) => void): () => void {
  const listen = (doc: Document) => {
    doc.addEventListener("pointerdown", listener, true)
    return () => doc.removeEventListener("pointerdown", listener, true)
  }
  const stopOuter = listen(document)
  const stopFrames = eachIframeDoc(() => true, listen)
  return () => {
    stopOuter()
    stopFrames()
  }
}

// 知らせた iframe のうち take が選んだ物の文書ごとに attach を行う（あとから知らせた iframe にも。同じ文書には 1 回）。attach が返した関数は、その文書が外れたときか、返した関数で外すときに呼ぶ
function eachIframeDoc(take: (frame: HTMLIFrameElement) => boolean, attach: (doc: Document) => () => void): () => void {
  const attached = new Map<Document, () => void>()
  const added = (frame: HTMLIFrameElement) => {
    const doc = frame.contentDocument
    if (!doc || attached.has(doc) || !take(frame)) return
    attached.set(doc, attach(doc))
  }
  const removed = (doc: Document) => {
    attached.get(doc)?.()
    attached.delete(doc)
  }
  for (const f of iframes) added(f)
  const watcher = { added, removed }
  watchers.add(watcher)
  return () => {
    watchers.delete(watcher)
    for (const detach of attached.values()) detach()
  }
}

// 枠の中で押したキー e を、ステージへ渡さず枠の中に任せるか: 日本語の変換中のキー、テキストFormで打ったキー（Escape は渡す）、ボタン・リンク・チェックボックスなどを押す Space と Enter
function keptInFrame(e: KeyboardEvent): boolean {
  if (e.isComposing || e.keyCode === 229) return true
  const target = elementOf(e.target)
  if (textFieldOf(target)) return e.key !== "Escape"
  const key = pressedKey(e, isMac())
  return (key === "Space" || key === "Enter") && takesPress(target)
}

// iframe frame の文書で押したキーと右クリックを、iframe の要素で起きたことにしてステージへ渡す（右クリックの位置は、いちばん外の窓の位置にする）。返した関数で外す
function forwardEvents(frame: HTMLIFrameElement): () => void {
  const doc = frame.contentDocument
  if (!doc) return () => {}
  const onKey = (e: KeyboardEvent) => {
    // 離したキーは、外で押したキーの続きを終えられるよう、いつも渡す
    if (e.type === "keydown" && keptInFrame(e)) return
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
  // マウスの e を、iframe の要素で起きたことにして渡す（位置は、いちばん外の窓の位置にする）
  const forwardMouse = (e: MouseEvent) => {
    const frameRect = frame.getBoundingClientRect()
    const scale = iframeScale(frame)
    const init: PointerEventInit = {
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
    }
    const pointer = e as PointerEvent
    const again =
      typeof pointer.pointerType === "string"
        ? new PointerEvent(e.type, {
            ...init,
            pointerId: pointer.pointerId,
            pointerType: pointer.pointerType,
            isPrimary: pointer.isPrimary,
          })
        : new MouseEvent(e.type, init)
    if (!frame.dispatchEvent(again)) e.preventDefault()
  }
  // 右ボタンの押し続け（長押しの右プレスメニュー・右クリックのメニューを離したときに開く）: 押す・離すも渡す。
  // マウスの動きはいつも渡す（押し続けの間の動きと、Space で開く右プレスメニューの位置が、外の窓の最後のポインタの位置で決まるため）
  const onRightDown = (e: PointerEvent) => {
    if (e.button === 2 && e.pointerType === "mouse") forwardMouse(e)
  }
  const onMouseMove = (e: PointerEvent) => {
    if (e.pointerType === "mouse") forwardMouse(e)
  }
  const onRightUp = (e: MouseEvent) => {
    if (e.button === 2) forwardMouse(e)
  }
  // Ctrl+ホイール（Mac は Cmd も。ピンチも）: ステージの拡大縮小が効くよう渡す。渡した物が止められたら、ブラウザが画面ごと拡大しないよう元も止める（ふつうのホイールは渡さず、中でスクロールする）
  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return
    const frameRect = frame.getBoundingClientRect()
    const scale = iframeScale(frame)
    const again = new WheelEvent("wheel", {
      clientX: frameRect.left + e.clientX * scale,
      clientY: frameRect.top + e.clientY * scale,
      screenX: e.screenX,
      screenY: e.screenY,
      deltaX: e.deltaX,
      deltaY: e.deltaY,
      deltaZ: e.deltaZ,
      deltaMode: e.deltaMode,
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
  doc.addEventListener("contextmenu", forwardMouse)
  doc.addEventListener("pointerdown", onRightDown)
  doc.addEventListener("pointermove", onMouseMove)
  doc.addEventListener("mouseup", onRightUp)
  doc.addEventListener("wheel", onWheel, { passive: false })
  return () => {
    doc.removeEventListener("wheel", onWheel)
    doc.removeEventListener("keydown", onKey)
    doc.removeEventListener("keyup", onKey)
    doc.removeEventListener("contextmenu", forwardMouse)
    doc.removeEventListener("pointerdown", onRightDown)
    doc.removeEventListener("pointermove", onMouseMove)
    doc.removeEventListener("mouseup", onRightUp)
  }
}
