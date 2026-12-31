// 内包: 選択の道具のドラッグで、箱を内包ボックスの中へ入れ、外へ出す
import { expect, type Page, test } from "./fixtures"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { addList } from "./helpers/list"
import { addBox, confirmBox, drawLine, items } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

// キャプションの文字を含む形のうち、一番内側の形（親は子の文字も含むので、並びの最後）
const item = (page: Page, caption: string) => items(page).filter({ hasText: caption }).last()

// 形の左上の近くをつかんで、(dx, dy) だけドラッグする。離す前に、入る先の枠の出た形を返す
async function drag(page: Page, caption: string, dx: number, dy: number) {
  const box = (await item(page, caption).boundingBox())!
  await page.mouse.move(box.x + 10, box.y + 10)
  await page.mouse.down()
  await page.mouse.move(box.x + 10 + dx, box.y + 10 + dy, { steps: 8 })
  const target = await page.locator('[data-drop-target="true"]').count()
  await page.mouse.up()
  return target
}

test("選択の道具で箱を内包ボックスの上へドラッグすると、入る先に枠が出て、離すとその中に入り、親のキャプションは子の上に出る。紙へドラッグすると外へ出る", async ({
  page,
}) => {
  await openFirstBook(page)
  await addBox(page, 100, 100, "親")
  await addBox(page, 500, 100, "子")
  await expect(page.locator('section[data-tool="@matomezu/base:select"]')).toHaveCount(1)
  const parent = (await item(page, "親").boundingBox())!
  const child = (await item(page, "子").boundingBox())!
  // ポインタ（子の左上から 10, 10 の所）を、親の真ん中へ
  const into = await drag(
    page,
    "子",
    parent.x + parent.width / 2 - child.x - 10,
    parent.y + parent.height / 2 - child.y - 10,
  )
  expect(into).toBe(1)
  await expect(items(item(page, "親"))).toHaveCount(1)
  // 子を持つ親は、キャプションを真ん中ではなく子の上に置く（子に重ねない）
  const caption = (await item(page, "親").getByText("親", { exact: true }).boundingBox())!
  expect(caption.y + caption.height).toBeLessThanOrEqual((await item(page, "子").boundingBox())!.y)
  const out = await drag(page, "子", 0, 300)
  expect(out).toBe(0)
  await expect(items(item(page, "親"))).toHaveCount(0)
})

test("選択の道具で親をドラッグすると子もついて動き、子をドラッグすると親の中で子だけが動く", async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 100, 100, "親")
  await addBox(page, 500, 100, "子")
  const parent = (await item(page, "親").boundingBox())!
  const child = (await item(page, "子").boundingBox())!
  await drag(page, "子", parent.x + parent.width / 2 - child.x - 10, parent.y + parent.height / 2 - child.y - 10)
  await expect(items(item(page, "親"))).toHaveCount(1)
  await expect(page.locator('section[data-tool="@matomezu/base:select"]')).toHaveCount(1)
  const p0 = (await item(page, "親").boundingBox())!
  const c0 = (await item(page, "子").boundingBox())!
  await page.mouse.move(p0.x + 6, p0.y + 6)
  await page.mouse.down()
  await page.mouse.move(p0.x + 6 + 100, p0.y + 6 + 120, { steps: 8 })
  await page.mouse.up()
  const p1 = (await item(page, "親").boundingBox())!
  const c1 = (await item(page, "子").boundingBox())!
  expect(Math.round(c1.x - c0.x)).toBe(Math.round(p1.x - p0.x))
  expect(Math.round(c1.y - c0.y)).toBe(Math.round(p1.y - p0.y))
  await drag(page, "子", 60, 40)
  const p2 = (await item(page, "親").boundingBox())!
  const c2 = (await item(page, "子").boundingBox())!
  expect(Math.round(p2.x)).toBe(Math.round(p1.x))
  expect(Math.round(c2.x - c1.x)).toBeGreaterThan(0)
  await expect(items(item(page, "親"))).toHaveCount(1)
})

test("箱のバーの縦の位置で「下」を選ぶと、子を持つ親のブロックが子の下に出る。「上」で上に戻る。子がある間の「真ん中」は上に出る", async ({
  page,
}) => {
  await openFirstBook(page)
  await addBox(page, 100, 100, "親")
  await addBox(page, 500, 100, "子")
  const parent = (await item(page, "親").boundingBox())!
  const child = (await item(page, "子").boundingBox())!
  await drag(page, "子", parent.x + parent.width / 2 - child.x - 10, parent.y + parent.height / 2 - child.y - 10)
  await expect(items(item(page, "親"))).toHaveCount(1)
  const captionTop = async () => (await item(page, "親").getByText("親", { exact: true }).boundingBox())!.y
  const childTop = async () => (await item(page, "子").boundingBox())!.y
  const choose = async (name: string) => {
    // 選んでいない間だけ押す（選んだ箱を押すと、ブロックを選ぶ）
    if ((await item(page, "親").getAttribute("data-selected")) !== "true") {
      const caption = (await item(page, "親").getByText("親", { exact: true }).boundingBox())!
      await page.mouse.click(caption.x + 4, caption.y + caption.height / 2)
      await expect(item(page, "親")).toHaveAttribute("data-selected", "true")
    }
    const bar = page.getByRole("toolbar", { name: "ボックスを変える" })
    await bar.getByRole("button", { name: "縦の位置" }).click()
    await bar.getByRole("menuitemradio", { name }).click()
  }
  await choose("下")
  await expect.poll(async () => (await captionTop()) > (await childTop())).toBe(true)
  await choose("上")
  await expect.poll(async () => (await captionTop()) < (await childTop())).toBe(true)
  await choose("真ん中")
  await expect.poll(async () => (await captionTop()) < (await childTop())).toBe(true)
})

test("箱の道具で内包ボックスの上へ持っていくと入る先に枠が出て、押すとその中に置く", async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 100, 100, "親")
  const parent = (await item(page, "親").boundingBox())!
  await pickFooterMenuTool(page, "箱")
  await page.mouse.move(parent.x + parent.width / 2, parent.y + parent.height / 2)
  await expect(page.locator('[data-drop-target="true"]')).toHaveCount(1)
  await expect(page.locator("[data-fits]")).toHaveAttribute("data-fits", "true")
  await expect(item(page, "親")).toHaveAttribute("data-drop-target", "true")
  await page.mouse.click(parent.x + parent.width / 2, parent.y + parent.height / 2)
  await confirmBox(page, "子")
  await expect(items(item(page, "親"))).toHaveCount(1)
  await expect(page.locator('[data-drop-target="true"]')).toHaveCount(0)
})

test("箱の道具でリストの上で押すと、リストは動かさずに、同じ親（ページ）の空きに置く。点線の影はその空きに出る", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = await addList(page, "L")
  const before = (await list.boundingBox())!
  await pickFooterMenuTool(page, "箱")
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await expect(page.locator('[data-drop-target="true"]')).toHaveCount(0)
  // 点線の影は、ポインタの所ではなく、置く空きに出る
  const ghost = (await page.locator("[data-fits]").boundingBox())!
  await page.mouse.click(before.x + before.width / 2, before.y + before.height / 2)
  await confirmBox(page, "横")
  const after = (await list.boundingBox())!
  expect(after).toEqual(before)
  const box = (await item(page, "横").boundingBox())!
  expect(Math.round(box.x)).toBe(Math.round(ghost.x))
  expect(Math.round(box.y)).toBe(Math.round(ghost.y))
  const apart = box.x >= after.x + after.width || box.y >= after.y + after.height || box.x + box.width <= after.x
  expect(apart).toBe(true)
})

test("線で結んだ箱をまとめて入れ、紙に出し、1回ずつ元に戻せる", async ({ page }) => {
  await openFirstBook(page)
  await addBox(page, 100, 100, "作業")
  await addBox(page, 100, 400, "Codex")
  await addBox(page, 400, 400, "matomezu")
  await drawLine(page, "Codex", "matomezu")
  const parent = item(page, "作業")
  const a = item(page, "Codex")
  const b = item(page, "matomezu")
  const pos = { x: 10, y: 10 }
  await a.click({ position: pos })
  await b.click({ position: pos, modifiers: ["Shift"] })
  await expect(a).toHaveAttribute("data-selected", "true")
  const before = (await a.boundingBox())!
  const gap = (await b.boundingBox())!.x - before.x
  const target = (await parent.boundingBox())!
  expect(await drag(page, "Codex", target.x + 25 - before.x, target.y + 45 - before.y)).toBe(1)
  await expect(items(parent)).toHaveCount(2)
  expect((await b.boundingBox())!.x - (await a.boundingBox())!.x).toBeCloseTo(gap, 0)
  const line = page.locator("[data-item]:not([data-shape])")
  await expect(line).toHaveCount(1)
  await drag(page, "Codex", 0, before.y - (await a.boundingBox())!.y)
  await expect(items(parent)).toHaveCount(0)
  await expect(line).toHaveCount(1)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(items(parent)).toHaveCount(2)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(items(parent)).toHaveCount(0)
  expect((await a.boundingBox())!.y).toBeCloseTo(before.y, 0)
})
