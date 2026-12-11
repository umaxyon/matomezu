// 字のドラッグの確かめ: 押したまま引く（CDP で送る）のと、始まった HTML のドラッグを数えるの
import type { Page } from "@playwright/test"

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
