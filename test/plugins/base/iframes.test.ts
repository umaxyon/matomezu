// 知らせた iframe の文書の受け取り（base/utils/iframes.tsx）: iframe が外れたら、その文書を見張りからも外す
import { expect, test } from "bun:test"
import { addStageIframe, onPressAnywhere, onStageIframes } from "../../../web/src/plugins/base/utils/iframes"

// 文書を 1 つ描いた iframe（作り直すたびに別の文書になる）
function frameIn(view: Element): HTMLIFrameElement {
  const frame = document.createElement("iframe")
  const doc = document.implementation.createHTMLDocument("")
  Object.defineProperty(frame, "contentDocument", { get: () => (frame.isConnected ? doc : null) })
  view.append(frame)
  return frame
}

test("iframe が外れたら、その文書から外す。画面から先に消えていても、見張りをやめたときに二度は外さない", () => {
  const view = document.createElement("div")
  document.body.append(view)
  const log: string[] = []
  const ids = new Map<Document, number>()
  const idOf = (doc: Document) => ids.get(doc) ?? (ids.set(doc, ids.size + 1).get(doc) as number)
  const stop = onStageIframes(view, doc => {
    log.push(`attach ${idOf(doc)}`)
    return () => log.push(`detach ${idOf(doc)}`)
  })
  const first = frameIn(view)
  const removeFirst = addStageIframe(first)
  first.remove()
  removeFirst()
  expect(log).toEqual(["attach 1", "detach 1"])
  const removeSecond = addStageIframe(frameIn(view))
  stop()
  removeSecond()
  expect(log).toEqual(["attach 1", "detach 1", "attach 2", "detach 2"])
  view.remove()
})

test("外れた iframe の文書の押しは受けず、残っている iframe と外の文書の押しは受け続ける", () => {
  const view = document.createElement("div")
  document.body.append(view)
  let pressed = 0
  const stop = onPressAnywhere(() => {
    pressed += 1
  })
  const [gone, kept] = [frameIn(view), frameIn(view)]
  const [goneDoc, keptDoc] = [gone.contentDocument as Document, kept.contentDocument as Document]
  const removeGone = addStageIframe(gone)
  const removeKept = addStageIframe(kept)
  removeGone()
  goneDoc.dispatchEvent(new Event("pointerdown"))
  expect(pressed).toBe(0)
  keptDoc.dispatchEvent(new Event("pointerdown"))
  document.dispatchEvent(new Event("pointerdown"))
  expect(pressed).toBe(2)
  removeKept()
  stop()
  view.remove()
})

test("枠の中で押したキーはステージへ渡すが、入力Formで打ったキーと変換中のキーは渡さない（Escape と、離したキーは渡す）", () => {
  const frame = frameIn(document.body)
  const doc = frame.contentDocument as Document
  doc.body.innerHTML = "<p>字</p><input>"
  const passed: string[] = []
  const listen = (e: KeyboardEvent) => passed.push(`${e.type} ${e.key}`)
  frame.addEventListener("keydown", listen)
  frame.addEventListener("keyup", listen)
  const remove = addStageIframe(frame)
  const press = (selector: string, type: string, key: string, init: KeyboardEventInit = {}) =>
    doc.querySelector(selector)?.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, ...init }))
  press("p", "keydown", "Delete")
  press("p", "keydown", "a", { isComposing: true })
  press("input", "keydown", "Delete")
  press("input", "keydown", "z", { ctrlKey: true })
  press("input", "keyup", " ")
  press("input", "keydown", "Escape", { isComposing: true })
  press("input", "keydown", "Escape")
  expect(passed).toEqual(["keydown Delete", "keyup  ", "keydown Escape"])
  remove()
  frame.remove()
})

test("枠の中のチェックボックス・ボタン・summary では、Space と Enter だけを押す動きに任せ、ほかのキーはステージへ渡す", () => {
  const frame = frameIn(document.body)
  const doc = frame.contentDocument as Document
  doc.body.innerHTML = '<input type="checkbox"><button>押す</button><details><summary>開く</summary></details>'
  const passed: string[] = []
  frame.addEventListener("keydown", e => passed.push(e.key))
  const remove = addStageIframe(frame)
  for (const selector of ["input", "button", "summary"])
    for (const key of [" ", "Enter", "z"])
      doc.querySelector(selector)?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }))
  expect(passed).toEqual(["z", "z", "z"])
  remove()
  frame.remove()
})
