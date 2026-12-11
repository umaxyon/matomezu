// 字のドラッグの確かめ: 押したまま引く（CDP で送る）のと、始まった HTML のドラッグを数えるの
import type { Locator, Page } from "@playwright/test"

interface Point {
  x: number
  y: number
}

// from で押し、to まで引いて離す（Playwright の mouse は、ボタンを押したまま動かすと、どの枠でもスクリプトを動かして待つ。スクリプトの動かない枠では止まるので、CDP で送る）
export async function dragSelect(page: Page, from: Point, to: Point) {
  const cdp = await page.context().newCDPSession(page)
  const send = (type: "mouseMoved" | "mousePressed" | "mouseReleased", at: Point, buttons: number) =>
    cdp.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", buttons, clickCount: 1 })
  await send("mouseMoved", from, 0)
  await send("mousePressed", from, 1)
  for (let i = 1; i <= 5; i++)
    await send("mouseMoved", { x: from.x + ((to.x - from.x) * i) / 5, y: from.y + ((to.y - from.y) * i) / 5 }, 1)
  await send("mouseReleased", to, 0)
  await cdp.detach()
}

// 始まった HTML のドラッグを数え始める（ドラッグは止めて、どこにも落とさない）。返した関数で数を読み、数えるのをやめる
export async function countDrags(page: Page): Promise<() => Promise<number>> {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Input.setInterceptDrags", { enabled: true })
  let dragged = 0
  cdp.on("Input.dragIntercepted", () => {
    dragged++
  })
  return async () => {
    await cdp.detach()
    return dragged
  }
}

// area の中の字 word の、左端の少し内と右端の少し内（字の高さの真ん中）。字を選ぶドラッグの始まりと終わりに使う
export async function wordEnds(area: Locator, word: string): Promise<{ from: Point; to: Point }> {
  return area.evaluate((pane, word) => {
    const walker = document.createTreeWalker(pane, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = (n as Text).data.indexOf(word)
      if (at < 0) continue
      const range = document.createRange()
      range.setStart(n, at)
      range.setEnd(n, at + word.length)
      const r = range.getBoundingClientRect()
      return { from: { x: r.left + 1, y: r.top + r.height / 2 }, to: { x: r.right - 1, y: r.top + r.height / 2 } }
    }
    throw new Error(`no ${word}`)
  }, word)
}
