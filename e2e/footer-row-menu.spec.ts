// フッタ行の空きの右クリックで、ブックの並びを選ぶメニュー（footer-row-context）: 押した所から上へ開き、10 行ほどを超えればスクロールする。
// 上下に分けた上の段のフッタ行から開いても窓に収まり、今のタブの行に印が付いて見える所まで送られる。選ぶとそのタブを開き、タブの並びを見える所まで送る
import { drawingPage, testBook } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { animationsDone } from "./helpers/motion"
import { CONTROL_CENTER_URL, openFirstBook } from "./helpers/url"

const MANY = Array.from({ length: 30 }, (_, i) => drawingPage(`p${i + 1}`, { title: `ページ ${i + 1}` }))

test.use({
  // 2 冊の並びは [値, 決め] と読まれるので、値を包んで渡す
  books: [
    [testBook("b1", "たくさん", MANY), testBook("b2", "となり", [drawingPage("q1", { title: "となりのページ" })])],
    { option: true },
  ],
})

const tabs = (page: Page) => page.getByRole("tablist", { name: "たくさん" })
const menu = (page: Page) => page.getByRole("menu")

// 書庫からブック title を「分割で開く」
async function openSplit(page: Page, title: string) {
  await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: title }).click()
  await page.getByRole("menuitem", { name: "分割で開く" }).click()
  await animationsDone(page)
}

// タブの並びの、タブの下の空き（タブがあふれて送られていても空いている所）を右クリックする
// 押した所の窓の中の高さを返す
async function rightClickGap(page: Page): Promise<number> {
  const box = await tabs(page).boundingBox()
  if (!box) throw new Error("タブの並びが見えない")
  await tabs(page).click({ button: "right", position: { x: box.width / 2, y: box.height - 2 } })
  return box.y + box.height - 2
}

test("上下に分けた上の段で、タブがあふれていても空きの右クリックでメニューが上へ開き、窓に収まってスクロールし、選んだタブを開いて見える所へ送る", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  await openLibraryScreen(page)
  await openSplit(page, "となり")
  await openSplit(page, "たくさん")
  await expect(tabs(page)).toBeVisible()
  await expect(page.getByRole("tab", { name: "となりのページ" })).toBeVisible()
  const row = await tabs(page).boundingBox()
  if (!row) throw new Error("タブの並びが見えない")
  // 上の段にいる（窓の下半分にはとなりの段がある）
  expect(row.y + row.height).toBeLessThan(800 / 2 + 40)
  // タブはあふれている
  expect(await tabs(page).evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true)

  const pressedAt = await rightClickGap(page)
  await expect(menu(page)).toBeVisible()
  const rows = menu(page).getByRole("menuitemradio")
  await expect(rows).toHaveCount(30)
  // 先頭の道具の行は付けない
  await expect(menu(page).getByRole("menuitem")).toHaveCount(0)
  await expect(rows.first()).toHaveAttribute("aria-checked", "true")
  // 押した所から上へ開き、窓に収まり、10 行ほどでスクロールする
  const box = await menu(page).boundingBox()
  if (!box) throw new Error("メニューが見えない")
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(Math.abs(box.y + box.height - pressedAt)).toBeLessThanOrEqual(1)
  expect(box.height).toBeLessThanOrEqual(300)
  expect(await menu(page).evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  await page.screenshot({ path: "test-results/footer-row-menu.png" })

  // 下の方の行を選ぶ: そのタブを開き、タブの並びを見える所まで送る
  await menu(page).getByRole("menuitemradio", { name: "ページ 25", exact: true }).click()
  await expect(menu(page)).toHaveCount(0)
  const chosen = tabs(page).getByRole("tab", { name: "ページ 25", exact: true })
  await expect(chosen).toHaveAttribute("aria-selected", "true")
  await expect(chosen).toBeInViewport()
  const strip = await tabs(page).boundingBox()
  const tab = await chosen.boundingBox()
  if (!strip || !tab) throw new Error("タブが見えない")
  expect(tab.x).toBeGreaterThanOrEqual(strip.x - 1)
  expect(tab.x + tab.width).toBeLessThanOrEqual(strip.x + strip.width + 1)
  // となりの段はそのまま
  await expect(page.getByRole("tab", { name: "となりのページ" })).toHaveAttribute("aria-selected", "true")

  // もう一度開くと、今のタブの行に印が付き、メニューの見える所にある
  await rightClickGap(page)
  const now = menu(page).getByRole("menuitemradio", { name: "ページ 25", exact: true })
  await expect(now).toHaveAttribute("aria-checked", "true")
  await expect(now).toBeFocused()
  const inside = await now.evaluate(el => {
    const m = el.closest('[role="menu"]')!.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    return r.top >= m.top - 1 && r.bottom <= m.bottom + 1
  })
  expect(inside).toBe(true)
})

test("タブの上の右クリックはタブのメニューのまま、ボタンの上では開かない", async ({ page }) => {
  await openFirstBook(page)
  await tabs(page).getByRole("tab", { name: "ページ 2", exact: true }).click({ button: "right" })
  await expect(menu(page).getByRole("menuitem", { name: "複製" })).toBeVisible()
  await expect(menu(page).getByRole("menuitemradio")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(menu(page)).toHaveCount(0)
  await tabs(page).getByRole("button", { name: "ページを足す" }).click({ button: "right" })
  await expect(menu(page)).toHaveCount(0)
})
