// 紙と、紙に置いた物を扱う e2e の補助
import { expect, type Locator, type Page } from "@playwright/test"
import { BODY } from "../text-widths"
import { pickFooterMenuTool } from "./footer-menu"
import { stillBox } from "./motion"

export const paper = (page: Page) => page.getByRole("img", { name: "紙" })

// 紙に置いた物（scope の中の物）
export const items = (scope: Page | Locator) => scope.locator("[data-item]")

// e2e が既定で置く見本のブック（test/sample-books.ts）の図面のページの、A4 横の紙の幅
const A4_LANDSCAPE_WIDTH = 1123

// A4 横の紙の上の 1px が、画面の何 px か
export async function zoomOf(page: Page) {
  return (await paper(page).boundingBox())!.width / A4_LANDSCAPE_WIDTH
}

// 物 at（既定は紙）が止まるのを待つ（続けて測った位置と大きさが同じになるまで）。止まらなければ、測った位置と大きさを
// 順に添えて落ちる（行き来しているのか、遅れて動き続けたのかを分ける）
export async function settled(page: Page, at: Locator = paper(page)) {
  let last = ""
  const seen: string[] = []
  try {
    await expect
      .poll(async () => {
        const now = JSON.stringify(await at.boundingBox())
        seen.push(now)
        const same = now === last
        last = now
        return same
      })
      .toBe(true)
  } catch (e) {
    throw new Error(`settled: did not stop; boxes measured in order:\n${seen.join("\n")}`, { cause: e })
  }
}

// 紙の左上から (x, y) の画面の座標
export async function onPaper(page: Page, x: number, y: number) {
  const at = await stillBox(paper(page))
  return { x: at.x + x, y: at.y + y }
}

// その場で書いている箱のブロック（置いた直後の最初のブロック・＋文追加のブロック）に字 text を書き、Escape で書き終える（空なら「箱」）
export async function confirmBox(page: Page, text = "") {
  const writer = page.getByLabel("ブロックを書く")
  await expect(writer).toBeFocused()
  await page.keyboard.type(text || "箱")
  await page.keyboard.press("Escape")
  await expect(writer).toBeHidden()
}

// 箱のツールを押し、紙の (x, y) に、最初のブロックに字 caption を書いた箱を置く（置いた箱を選んだまま）
export async function addBox(page: Page, x: number, y: number, caption = "") {
  await pickFooterMenuTool(page, "箱")
  const at = await onPaper(page, x, y)
  await page.mouse.click(at.x, at.y)
  await confirmBox(page, caption)
}

// 「見出し」と本文 BODY の 2 つのブロックを書いた箱を置き、選んだままにする
export async function addBodyBox(page: Page) {
  await addBox(page, 120, 120, "見出し")
  await page.getByRole("button", { name: "＋文追加" }).click()
  await confirmBox(page, BODY)
}

// 箱 from の右の〇から、箱 to の左の辺の近くへ引く
export async function drawLine(page: Page, from: string, to: string) {
  const a = items(page).filter({ hasText: from })
  const b = (await items(page).filter({ hasText: to }).boundingBox())!
  const s = (await a.boundingBox())!
  await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2)
  const r = (await a.locator('[data-port="r"]').boundingBox())!
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + 10, b.y + b.height / 2, { steps: 5 })
  await page.mouse.up()
}
