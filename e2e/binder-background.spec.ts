// バインダ背景（スライドのバインダが並びの外に持つ背景のページ 1 枚）: バインダのどのスライドにも中身の下に敷かれ、ふだんは触れない。
// 「背景を編集」でバインダ背景を直す背景編集モードに入ると、帯が「バインダ背景を編集中」になり、ページの中身が薄くなって、バインダ背景の形を選んで動かせる。
// フッタメニューの「バインダ背景」で、開いているスライドに敷くか敷かないかを変えられる（敷かないスライドには、モードを出ると描かない）

import { drawingPage, SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import type { BinderEntry } from "../web/src/core/schema/book"
import { expect, type Page, test } from "./fixtures"
import { band } from "./helpers/background"
import { footerMenu } from "./helpers/footer-menu"
import { paper, settled } from "./helpers/paper"
import { pickFromMenu } from "./helpers/stage-menu"
import { bookScreenUrl, openFirstBook } from "./helpers/url"

const binder = testBinder(
  "f1",
  "スライド",
  SLIDE,
  testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }),
  testPage(SLIDE, "p2", { title: "2", paper: "@matomezu/base:ratio-16x9" }),
)
const withBackground: BinderEntry = {
  ...binder,
  background: withSlide(binder.background as never, [
    {
      id: "bg1",
      x: 100,
      y: 100,
      item: "@matomezu/slide:slide-ellipse",
      w: 300,
      h: 200,
      props: { fill: "#f6c177", stroke: "#286983", width: 3 },
    },
  ]),
}

test.use({ books: [testBook("b1", "スライド", [withBackground])] })

const bg = (page: Page) => page.locator('[data-item="bg1"]')
// ページ一覧の i 番目のスライドを開くボタン
const slide = (page: Page, i: number) => page.locator("[data-page-list] [data-page]").nth(i).locator("button")

// 帯の中の字のうち、途中で折り返している物（字の行の頭の位置を数える）
const wrappedTexts = (page: Page) =>
  band(page).evaluate(el =>
    [...el.querySelectorAll("span, button")]
      .filter(part => {
        const range = document.createRange()
        range.selectNodeContents(part)
        return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size !== 1
      })
      .map(part => part.textContent),
  )

test("バインダ背景は、どのスライドにも敷かれてふだんは触れず、背景編集モードで選べる。敷かないにしたスライドには描かない", async ({
  page,
}) => {
  await openFirstBook(page)
  await expect(bg(page)).toHaveCount(1)
  // ふだんは、バインダ背景の形を押しても選べない
  const box = (await bg(page).boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(page.locator("[data-grip]")).toHaveCount(0)
  // ほかのスライドにも敷かれる
  await slide(page, 1).click()
  await expect(bg(page)).toHaveCount(1)
  await pickFromMenu(page, "背景を編集")
  await expect(band(page)).toContainText("バインダ背景を編集中")
  await expect(page.locator("[data-content-dimmed]")).toHaveCount(1)
  // モードに入るとページ一覧が消えてステージが動くので、測り直して押す
  const moved = (await bg(page).boundingBox())!
  await page.mouse.click(moved.x + moved.width / 2, moved.y + moved.height / 2)
  await expect(page.locator("[data-grip]").first()).toBeVisible()
  // ドラッグで動かしても、選んだまま
  await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height / 2)
  await page.mouse.down()
  await page.mouse.move(moved.x + moved.width / 2 + 60, moved.y + moved.height / 2 + 40, { steps: 5 })
  await page.mouse.up()
  await expect.poll(async () => (await bg(page).boundingBox())!.x).toBeGreaterThan(moved.x + 30)
  await expect(page.locator("[data-grip]").first()).toBeVisible()
  // 開いているスライドに敷かないことにする（直している間は描いたまま）
  const off = band(page).getByRole("button", { name: "敷かない" })
  await off.click()
  await expect(off).toHaveAttribute("aria-pressed", "true")
  await expect(bg(page)).toHaveCount(1)
  await band(page).getByRole("button", { name: "終了" }).click()
  await expect(band(page)).toHaveCount(0)
  await expect(bg(page)).toHaveCount(0)
  await slide(page, 0).click()
  await expect(bg(page)).toHaveCount(1)
})

test("バインダ背景を編集中の帯は、場所があるうちは、ボタンの字を折り返さず、ステージの真ん中に出る", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1040, height: 800 })
  await openFirstBook(page)
  await pickFromMenu(page, "背景を編集")
  await expect(band(page)).toContainText("バインダ背景を編集中")
  expect(await wrappedTexts(page)).toEqual([])
  const off = await band(page).evaluate(el => {
    const stage = (el as HTMLElement).offsetParent!.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    return box.left + box.width / 2 - (stage.left + stage.width / 2)
  })
  expect(Math.abs(off)).toBeLessThan(1)
})

test("バインダ背景を編集中の帯は、ステージが狭いと、字を折り返さずに入らないボタンを丸ごと次の行へ送り、どの行も真ん中に寄せる", async ({
  page,
}) => {
  await page.setViewportSize({ width: 460, height: 800 })
  await openFirstBook(page)
  await pickFromMenu(page, "背景を編集")
  await expect(band(page)).toContainText("バインダ背景を編集中")
  expect(await wrappedTexts(page)).toEqual([])
  // 行ごとの、真ん中の帯の真ん中からのずれ（帯の直の子を、縦の真ん中の位置で行に分ける）
  const rows = await band(page).evaluate(el => {
    const box = el.getBoundingClientRect()
    const byRow = new Map<number, DOMRect[]>()
    for (const child of el.children) {
      const r = child.getBoundingClientRect()
      const middle = Math.round(r.top + r.height / 2)
      byRow.set(middle, [...(byRow.get(middle) ?? []), r])
    }
    return [...byRow.values()].map(
      row => (Math.min(...row.map(r => r.left)) + Math.max(...row.map(r => r.right))) / 2 - (box.left + box.width / 2),
    )
  })
  expect(rows).toHaveLength(2)
  for (const off of rows) expect(Math.abs(off)).toBeLessThan(1)
  // 帯は、ステージからはみ出さない
  const over = await band(page).evaluate(el => {
    const stage = (el as HTMLElement).offsetParent!.getBoundingClientRect()
    const box = el.getBoundingClientRect()
    return Math.max(stage.left - box.left, box.right - stage.right)
  })
  expect(over).toBeLessThanOrEqual(0)
})

test("背景編集モードの間はページ一覧が消えて表示領域が広がるが、終了すると、紙は入る前の位置に戻る", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openFirstBook(page)
  await page.evaluate(async () => void (await document.fonts.ready))
  await footerMenu(page)
  await page.getByRole("button", { name: "ページ全体を収める" }).first().click()
  await settled(page)
  const before = (await paper(page).boundingBox())!
  await pickFromMenu(page, "背景を編集")
  await expect(band(page)).toBeVisible()
  // 広がった表示領域の真ん中に置き直す
  await expect.poll(async () => (await paper(page).boundingBox())!.x).toBeLessThan(before.x - 30)
  await band(page).getByRole("button", { name: "終了" }).click()
  await expect(page.locator("[data-page-list]")).toBeVisible()
  await settled(page)
  const after = (await paper(page).boundingBox())!
  expect(after.x).toBeCloseTo(before.x, 0)
  expect(after.y).toBeCloseTo(before.y, 0)
})

test.describe("ほかのブックの参照", () => {
  test.use({
    books: [
      [
        testBook("b1", "スライド", [withBackground]),
        testBook("b2", "まとめ", [
          drawingPage("c1", { title: "表紙" }),
          { kind: "reference", id: "r1", of: { kind: "binder", id: "f1" } },
        ]),
      ],
      {},
    ],
  })

  test("ほかのブックの参照で見せるスライドにも、バインダ背景を敷く", async ({ page }) => {
    await page.goto(bookScreenUrl("b2", "c1"))
    await page.getByRole("tab", { name: "スライド" }).click()
    await expect(page.locator('[data-reference="shown"] ellipse')).toHaveCount(1)
  })
})
