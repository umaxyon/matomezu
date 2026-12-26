import type { Page } from "@playwright/test"
import { expect, test } from "./fixtures"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { afterFrames } from "./helpers/frames"
import { items, onPaper } from "./helpers/paper"
import { storedBooks } from "./helpers/stored"
import { openFirstBook } from "./helpers/url"

// シェイプパネルからテーブルの箱を紙の (x, 150) に置き、列 columns を足す
async function addTable(page: Page, x: number, name: string, columns: readonly string[]) {
  await pickFooterMenuTool(page, "形")
  const panel = page.getByRole("toolbar", { name: "ツール" }).getByRole("group", { name: "形" })
  await panel.getByRole("button", { name: "テーブルの箱" }).hover()
  await panel.getByRole("button", { name: "テーブルの箱" }).click()
  await expect(panel).toBeHidden()
  const at = await onPaper(page, x, 150)
  await page.mouse.click(at.x, at.y)
  const dialog = page.getByRole("dialog", { name: "テーブルの箱の追加" })
  await dialog.getByLabel("テーブル名", { exact: true }).fill(name)
  await dialog.getByRole("button", { name: "追加" }).click()
  await expect(dialog).toBeHidden()
  const table = items(page).filter({ hasText: name })
  for (const column of columns) {
    await table.getByRole("button", { name: "行の追加: 列" }).click()
    const row = page.getByRole("dialog", { name: "行の追加" })
    await row.getByLabel("列名", { exact: true }).fill(column)
    await row.getByRole("button", { name: "追加" }).click()
    await expect(row).toBeHidden()
  }
  return table
}

interface StoredLine {
  item: string
  props: { enterPart?: string }
}
// 置いてあるブックの、線の項目の全部
const storedLines = async (page: Page): Promise<StoredLine[]> =>
  (await storedBooks(page.request)).flatMap(b =>
    ((b.lineup ?? []) as { items?: StoredLine[] }[]).flatMap(p =>
      (p.items ?? []).filter(i => i.item === "@matomezu/line:connector-line"),
    ),
  )

test("テーブルの箱の〇から、別の箱の列の上へ引くと、線の終点はその列につながる。同じ箱の別の列へ 2 本目も引ける", async ({
  page,
}) => {
  await openFirstBook(page)
  const orders = await addTable(page, 150, "orders", ["user_id"])
  const users = await addTable(page, 550, "users", ["id", "email"])
  const empty = await onPaper(page, 600, 600)
  await page.mouse.click(empty.x, empty.y) // 選択を外す
  const drawTo = async (column: string) => {
    const s = (await orders.boundingBox())!
    await page.mouse.move(s.x + s.width / 2, s.y + s.height / 2)
    const right = orders.locator('[data-port="r"]')
    await expect(right).toBeVisible()
    const r = (await right.boundingBox())!
    const row = (await users.locator("[data-row]").filter({ hasText: column }).boundingBox())!
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2)
    await page.mouse.down()
    await page.mouse.move(row.x + 20, row.y + row.height / 2, { steps: 5 })
    await page.mouse.up()
  }
  await drawTo("id")
  await expect.poll(async () => (await storedLines(page)).length).toBe(1)
  await drawTo("email")
  await expect.poll(async () => (await storedLines(page)).length).toBe(2)
  const parts = (await storedLines(page)).map(l => l.props.enterPart)
  expect(new Set(parts).size).toBe(2)
  expect(parts.every(p => typeof p === "string")).toBe(true)
})

test("テーブルの箱の列をつかんで同じ箱の別の列の上へ落とすと、列の並びが変わる。元の所に落とすと変わらない", async ({
  page,
}) => {
  await openFirstBook(page)
  const users = await addTable(page, 200, "users", ["id", "email", "name"])
  const names = () => users.locator("[data-row]").allTextContents()
  await expect.poll(names).toEqual(["id", "email", "name"])
  const drag = async (column: string, toY: (r: { y: number; height: number }) => number, target: string) => {
    const from = (await users.locator("[data-row]").filter({ hasText: column }).boundingBox())!
    const to = (await users.locator("[data-row]").filter({ hasText: target }).boundingBox())!
    await page.mouse.move(from.x + 30, from.y + from.height / 2)
    await page.mouse.down()
    await page.mouse.move(from.x + 30, toY(to), { steps: 8 })
    await page.mouse.up()
  }
  // name を id の上半分へ落とす → id の前
  await drag("name", r => r.y + 3, "id")
  await expect.poll(names).toEqual(["name", "id", "email"])
  // id を、すぐ下の email の上半分へ落とすと元の所なので変わらない
  await drag("id", r => r.y + 3, "email")
  await expect.poll(names).toEqual(["name", "id", "email"])
  // name を email の下半分へ落とす → 最後
  await drag("name", r => r.y + r.height - 3, "email")
  await expect.poll(names).toEqual(["id", "email", "name"])
})

test("箱の行をつかんで動かしている間に Escape を押すと、並べ替えをやめる。そのまま動かして離しても並びは変わらず、箱の選択は残る", async ({
  page,
}) => {
  await openFirstBook(page)
  const users = await addTable(page, 200, "users", ["id", "email", "name"])
  const rows = users.locator("[data-row]")
  await expect(rows).toHaveText(["id", "email", "name"])
  const from = (await rows.nth(2).boundingBox())!
  const to = (await rows.nth(0).boundingBox())!
  await page.mouse.move(from.x + 30, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + 30, to.y + 3, { steps: 8 })
  await expect(users.locator("[data-carried]")).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(users.locator("[data-carried]")).toHaveCount(0)
  await page.mouse.move(from.x + 32, to.y + 5, { steps: 4 })
  await afterFrames(page)
  await expect(users.locator("[data-carried]")).toHaveCount(0)
  await page.mouse.up()
  await afterFrames(page)
  await expect(rows).toHaveText(["id", "email", "name"])
  await expect(users).toHaveAttribute("data-selected", "true")
  // 取り消したあとも、ダブルクリックで行の編集を開ける
  await rows.nth(2).dblclick()
  await expect(page.getByRole("dialog", { name: "行の編集" })).toBeVisible()
})
