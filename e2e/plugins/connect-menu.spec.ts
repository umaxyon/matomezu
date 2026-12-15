import { expect, type Page, test } from "../fixtures"
import { pagesIn } from "../helpers/books"
import { drawLine, items } from "../helpers/paper"
import { storedBook } from "../helpers/stored"
import { openFirstBook } from "../helpers/url"

// 接点ハンドルから引けるつなぐものが 2 つあるページ（追加プラグインの見本 ex4 のマップ: 標準の線と関係線）で、離したときにどちらで引くかを選ぶ。
// 関係線は同じ種類の形だけをつなぐ（見本の connects）

const LINE = "@matomezu/line:connector-line"

const box = (id: string, x: number, y: number, caption: string) => ({
  id,
  item: "@matomezu/box:shape-box",
  x,
  y,
  w: 120,
  h: 60,
  blocks: [{ id: `${id}-1`, text: caption, align: "left" }],
  props: {},
})
const map = {
  id: "map-1",
  title: "マップ",
  lineup: [
    {
      kind: "page",
      id: "map-p1",
      type: "ex4:map",
      title: "P",
      paper: "@matomezu/base:a4",
      orientation: "landscape",
      items: [
        box("a", 60, 60, "駅"),
        box("b", 360, 60, "店"),
        { id: "h", item: "@matomezu/box:shape-heading", x: 360, y: 300, props: { text: "見出し", fontSize: 24 } },
      ],
    },
  ],
}

test.use({
  hostArgs: ["--plugin", "test/added-plugins/ex4"],
  enabledPlugins: ["ex4"],
  books: [map],
})

const drawn = async (page: Page) => {
  const found = await storedBook(page.request, map.id)
  return pagesIn<{ items: { item: string; from?: string }[] }>(found)[0]!
    .items.filter(i => i.from)
    .map(i => i.item)
}

test("2 種類のつなぐもので引ける相手の上で離すと、メニューで選んだ物を引く。次は最後に選んだ物が先頭に出る", async ({
  page,
}) => {
  await openFirstBook(page)
  const menu = page.getByRole("menu")
  const rows = menu.getByRole("menuitem")
  // 接点ハンドルは 1 組だけ
  await items(page).filter({ hasText: "駅" }).hover()
  await expect(page.locator("[data-port]")).toHaveCount(4)

  // Escape か外を押すと、引かずに閉じる
  await drawLine(page, "駅", "店")
  await expect(rows).toHaveText(["関係線", "線"])
  await page.keyboard.press("Escape")
  await expect(menu).toHaveCount(0)
  await drawLine(page, "駅", "店")
  await expect(menu).toBeVisible()
  await page.mouse.click(700, 700)
  await expect(menu).toHaveCount(0)
  // 選んでいる間に紙が動いても、引かずに閉じる
  await drawLine(page, "駅", "店")
  await expect(menu).toBeVisible()
  await page.mouse.move(700, 600)
  await page.mouse.wheel(0, 60)
  await expect(menu).toHaveCount(0)
  expect(await drawn(page)).toEqual([])

  await drawLine(page, "駅", "店")
  await rows.filter({ hasText: /^線$/ }).click()
  await expect(menu).toHaveCount(0)
  await expect.poll(() => drawn(page)).toEqual([LINE])

  // 最後に選んだ物が先頭。もう引いてある線は薄く出て押せず、関係線は引ける
  await drawLine(page, "駅", "店")
  await expect(rows).toHaveText(["線", "関係線"])
  await expect(rows.first()).toBeDisabled()
  await rows.last().click()
  await expect.poll(() => drawn(page)).toEqual([LINE, "ex4:relation"])
})

test("1 種類でしか引けない相手の上で離すと、メニューを出さずに引く", async ({ page }) => {
  await openFirstBook(page)
  await drawLine(page, "駅", "見出し")
  await expect.poll(() => drawn(page)).toEqual([LINE])
  await expect(page.getByRole("menu")).toHaveCount(0)
})
