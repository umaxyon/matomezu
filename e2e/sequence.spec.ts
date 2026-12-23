// シーケンス図のページ（@matomezu/sequence）: 作ってすぐは名前の箱 2 つと矢印 1 本。足して書く・線から線へ引いて結ぶ・動かして並べ替える・消して元に戻す
import { expect, type Page, test } from "./fixtures"
import { newBook } from "./helpers/new-book"
import { paper, settled } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

const steps = (page: Page) => paper(page).locator("[data-step]")
const lifelines = (page: Page) => paper(page).locator("[data-lifeline]")
const strips = (page: Page) => paper(page).locator("[data-strip]")
const stepIds = (page: Page) => steps(page).evaluateAll(all => all.map(x => x.getAttribute("data-step")))

async function sequenceBook(page: Page) {
  await openFirstBook(page)
  const add = await newBook(page, "やり取り", "シーケンス図")
  await add.getByLabel("ライフライン 1").fill("利用者")
  await add.getByLabel("ライフライン 2").fill("サーバー")
  await add.getByRole("button", { name: "作成" }).click()
  await expect(paper(page)).toBeVisible()
  await settled(page)
}

test("作ってすぐは箱 2 つと矢印 1 本。Enter で字を書き、Tab で下に足して続けて書く。元に戻すと、足した矢印が字ごと消える", async ({
  page,
}) => {
  await sequenceBook(page)
  await expect(lifelines(page)).toHaveCount(2)
  await expect(steps(page)).toHaveCount(1)
  await steps(page).click()
  await page.keyboard.press("Enter")
  await page.keyboard.type("頼む")
  await page.keyboard.press("Enter")
  await expect(paper(page).getByText("頼む")).toBeVisible()
  await page.keyboard.press("Tab")
  await page.keyboard.type("もう一度頼む")
  await page.keyboard.press("Enter")
  await expect(steps(page)).toHaveCount(2)
  await expect(paper(page).getByText("もう一度頼む")).toBeVisible()
  await page.keyboard.press("Control+z")
  await expect(steps(page)).toHaveCount(1)
  await expect(paper(page).getByText("頼む", { exact: true })).toBeVisible()
})

test("縦の線の＋から、ほかの線へ引くと矢印が足され、同じ線で離すと自分への矢印になる", async ({ page }) => {
  await sequenceBook(page)
  const [a, b] = [(await strips(page).nth(0).boundingBox())!, (await strips(page).nth(1).boundingBox())!]
  const pull = async (from: typeof a, to: typeof a) => {
    const x = from.x + from.width / 2
    await page.mouse.move(x, from.y + from.height - 3)
    const plus = paper(page).getByRole("button", { name: "ここから矢印を引く" })
    const at = (await plus.boundingBox())!
    await page.mouse.move(x, at.y + at.height / 2)
    await page.mouse.down()
    await page.mouse.move(x + 30, at.y + 20, { steps: 4 })
    await page.mouse.move(to.x + to.width / 2, at.y + 20, { steps: 4 })
    await page.mouse.up()
    await expect(paper(page).getByRole("textbox", { name: "字" })).toBeFocused()
  }
  await pull(b, a)
  await page.keyboard.type("返す")
  await page.keyboard.press("Enter")
  await expect(steps(page)).toHaveCount(2)
  await pull((await strips(page).nth(1).boundingBox())!, b)
  await page.keyboard.type("確かめる")
  await page.keyboard.press("Enter")
  await expect(steps(page)).toHaveCount(3)
  const text = (await paper(page).getByText("確かめる").boundingBox())!
  expect(text.x).toBeGreaterThan(b.x)
})

test("矢印を上へ動かすと順番が、名前の箱を左へ動かすと並びが替わる。箱を消すと矢印も消え、元に戻せる", async ({
  page,
}) => {
  await sequenceBook(page)
  await steps(page).click()
  await page.keyboard.press("Tab")
  await page.keyboard.type("後")
  await page.keyboard.press("Enter")
  await expect(steps(page)).toHaveCount(2)
  const before = await stepIds(page)
  const second = (await steps(page).nth(1).boundingBox())!
  const first = (await steps(page).nth(0).boundingBox())!
  await page.mouse.move(second.x + 20, second.y + second.height / 2)
  await page.mouse.down()
  await page.mouse.move(second.x + 20, first.y - 6, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => stepIds(page)).toEqual([...before].reverse())

  const box = (await lifelines(page).nth(1).boundingBox())!
  const left = (await lifelines(page).nth(0).boundingBox())!
  await page.mouse.move(box.x + 10, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(left.x - 10, box.y + 10, { steps: 6 })
  await page.mouse.up()
  const user = paper(page).getByText("利用者")
  await expect.poll(async () => (await user.boundingBox())!.x).toBeGreaterThan(left.x + left.width)

  await page.keyboard.press("Delete")
  await expect(lifelines(page)).toHaveCount(1)
  await expect(steps(page)).toHaveCount(0)
  await page.keyboard.press("Control+z")
  await expect(lifelines(page)).toHaveCount(2)
  await expect(steps(page)).toHaveCount(2)
})

test("名前は Shift+Enter で改行し、Enter で確定する。3 行を超えた分は … で切れ、書いている間は全部見える", async ({
  page,
}) => {
  await sequenceBook(page)
  const server = lifelines(page).nth(1)
  await strips(page).nth(1).waitFor()
  await server.click()
  await page.keyboard.press("F2")
  const editor = paper(page).getByRole("textbox", { name: "キャプション" })
  await expect(editor).toBeFocused()
  await page.keyboard.press("Control+a")
  for (const [i, line] of ["受付", "在庫", "会計", "配送"].entries()) {
    if (i > 0) await page.keyboard.press("Shift+Enter")
    await page.keyboard.type(line)
  }
  await expect(editor).toContainText("配送")
  await page.keyboard.press("Enter")
  await expect(editor).toHaveCount(0)
  await expect(server).toContainText("会計…")
  await expect(server).not.toContainText("配送")
})
