// フッタメニューの並び: 左に拡大縮小・分割・元に戻す・設定の組、真ん中にページのタイプのツールとスクラップトレイの台、右端にコントロールセンター。
// どのボタンも乗せると名前の吹き出しが上に出る。狭ければツールだけを「その他のツール」に畳み、どのツールも選べる
import { drawingPage, SLIDE, testBinder, testBook, testPage } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { footerMenu } from "./helpers/footer-menu"
import { lowerLibrary } from "./helpers/split"
import { menuOf, menuTrigger } from "./helpers/stage-menu"
import { bookScreenUrl, stagesUrl } from "./helpers/url"

test.use({
  reducedMotion: "reduce",
  books: [
    [
      testBook("b1", "見本", [
        drawingPage("p1", { title: "図面" }),
        testPage("@matomezu/markdown:markdown", "m1", { title: "文章", text: "本文" }),
        testBinder(
          "s0",
          "スライド",
          SLIDE,
          testPage(SLIDE, "s1", { title: "スライド 1", paper: "@matomezu/base:ratio-16x9" }),
        ),
      ]),
    ],
    {},
  ] as never,
})

const menu = (page: Page, i = 0) => menuOf(menuTrigger(page, i))
const tools = (page: Page, i = 0) => menu(page, i).getByRole("toolbar", { name: "ツール" })
const more = (page: Page, i = 0) => tools(page, i).getByRole("button", { name: "その他のツール" })
// 出ている吹き出しの文字
const bubble = (page: Page) => page.locator("body > span[data-side]")

// フッタメニューのボタンの名前と、画面での位置（左から）
const buttonsOf = (page: Page, i = 0) =>
  menu(page, i).evaluate(el =>
    [...el.querySelectorAll("button")].map(b => {
      const r = b.getBoundingClientRect()
      return { name: b.getAttribute("aria-label") ?? "", left: r.left, right: r.right, title: b.title }
    }),
  )

test("左の組・真ん中のツールの台・右端のコントロールセンターの順に並び、ツールは残りの幅の真ん中に寄る", async ({
  page,
}) => {
  await page.goto(bookScreenUrl("b1", "s1"))
  await footerMenu(page)
  await expect(more(page)).toHaveCount(0)
  const all = await buttonsOf(page)
  const names = all.map(b => b.name)
  const order = [
    "初めの位置に戻す",
    "画面を分割",
    "元に戻す",
    "背景を編集",
    "印刷プレビュー",
    "形",
    "スクラップトレイを開く",
    "コントロールセンター",
  ]
  const at = order.filter(n => n !== "背景を編集").map(n => names.indexOf(n))
  expect(at).not.toContain(-1)
  expect(at).toEqual([...at].sort((a, b) => a - b))
  expect(names).not.toContain("郵便箱")
  expect(names).not.toContain("書庫を開く")
  const row = (await menu(page).boundingBox())!
  const tray = (await menu(page).locator("[data-footer-tools]").boundingBox())!
  const left = all[names.indexOf("印刷プレビュー")]!.right
  const right = all.at(-1)!.left
  expect(row.x + row.width - all.at(-1)!.right).toBeLessThan(12)
  expect(Math.abs(tray.x - left - (right - tray.x - tray.width))).toBeLessThan(8)
})

test("ツールの無いページでは、真ん中を空けて、コントロールセンターは右端のまま", async ({ page }) => {
  await page.goto(bookScreenUrl("b1", "m1"))
  await footerMenu(page)
  const row = (await menu(page).boundingBox())!
  const end = (await buttonsOf(page)).at(-1)!
  expect(end.name).toBe("コントロールセンター")
  expect(row.x + row.width - end.right).toBeLessThan(12)
})

test("どのボタンも、乗せると名前の吹き出しがボタンの上に出て、フッタメニューが下がると消える", async ({ page }) => {
  await page.goto(bookScreenUrl("b1", "s1"))
  await footerMenu(page)
  for (const button of await menu(page).getByRole("button").all()) {
    const name = (await button.getAttribute("aria-label"))!
    expect(await button.getAttribute("title")).toBeNull()
    await button.hover({ force: true })
    await expect(bubble(page)).toContainText(name)
    const at = (await button.boundingBox())!
    const shown = (await bubble(page).boundingBox())!
    expect(shown.y + shown.height).toBeLessThanOrEqual(at.y + 1)
  }
  await menu(page).getByRole("button", { name: "画面を分割" }).click()
  await expect(bubble(page)).toHaveCount(0)
})

test("画面を分けて狭くしても、入り切らないツールは「その他のツール」から置け、どのボタンも切れない", async ({
  page,
}) => {
  await page.goto(bookScreenUrl("b1", "s1"))
  await footerMenu(page)
  const all = await tools(page)
    .getByRole("button")
    .evaluateAll(els => els.map(e => e.getAttribute("aria-label")))
  await tools(page).getByRole("button", { name: "形", exact: true }).click()
  const shapes = await page
    .getByRole("group", { name: "形", exact: true })
    .getByRole("button")
    .evaluateAll(els => els.map(e => e.getAttribute("aria-label")))

  await page.goto(
    stagesUrl([
      { book: "b1", page: "s1" },
      { book: "b1", page: "p1" },
    ]),
  )
  await footerMenu(page)
  await expect(more(page)).toBeVisible()
  const row = (await menu(page).boundingBox())!
  for (const b of await buttonsOf(page)) expect(b.right, b.name).toBeLessThanOrEqual(row.x + row.width)
  await expect(menu(page).getByRole("button", { name: "スクラップトレイを開く" })).toBeVisible()
  await more(page).click()
  const panel = page.getByRole("group", { name: "その他のツール" })
  const folded = await panel.getByRole("button").evaluateAll(els => els.map(e => e.getAttribute("aria-label")))
  const shown = await tools(page)
    .locator("> * > button")
    .evaluateAll(els => els.map(e => e.getAttribute("aria-label")))
  expect([...shown, ...folded].sort()).toEqual([...all.filter(n => n !== "形"), ...shapes].sort())
  await panel.getByRole("button").first().click()
  await footerMenu(page)
  await expect(more(page)).toHaveAttribute("aria-pressed", "true")
})

test("「書庫を開く」は紙の右クリックのメニューのいちばん下に、区切り線を挟んで出る", async ({ page }) => {
  await page.goto(bookScreenUrl("b1", "p1"))
  const paper = (await page.locator("[data-paper]").first().boundingBox())!
  await page.mouse.click(paper.x + 200, paper.y + 200, { button: "right" })
  const last = page.getByRole("menuitem").last()
  await expect(last).toHaveAccessibleName("書庫を開く")
  await last.click()
  await expect(lowerLibrary(page)).toBeVisible()
})
