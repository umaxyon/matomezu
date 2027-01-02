// 人と鳥のシェイプ: 追加と編集のダイアログで向き・鳥の種類・配色を選ぶ。編集では、選んだ物がすぐ紙の絵に映る
import { DRAWING, testBook, testPage } from "../test/lineup"
import { expect, test } from "./fixtures"
import { aiWrite } from "./helpers/ai"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { items, paper } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

async function addFromPanel(page: import("@playwright/test").Page, name: string) {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "形")
  await page
    .getByRole("toolbar", { name: "ツール" })
    .getByRole("group", { name: "形" })
    .getByRole("button", { name, exact: true })
    .click()
  const p = (await paper(page).boundingBox())!
  await page.mouse.click(p.x + 200, p.y + 150)
}

test("人は右向きで置かれ、編集で左を選ぶと決める前から絵だけが左右に返り、キャンセルで戻り、確定で残る", async ({
  page,
}) => {
  await addFromPanel(page, "人")
  const add = page.getByRole("dialog", { name: "絵の追加" })
  await expect(add.getByRole("radio", { name: "右", exact: true })).toBeChecked()
  await add.getByLabel("キャプション").fill("利用者")
  await add.getByRole("button", { name: "追加" }).click()
  const flipped = items(page).first().locator('svg g[transform*="scale(-1"]')
  await expect(items(page).first()).toContainText("利用者")
  await expect(flipped).toHaveCount(0)

  const edit = page.getByRole("dialog", { name: "絵の編集" })
  await items(page).first().dblclick()
  await edit.getByTitle("左", { exact: true }).click()
  await expect(flipped).toHaveCount(1)
  await edit.getByRole("button", { name: "キャンセル" }).click()
  await expect(flipped).toHaveCount(0)
  await items(page).first().dblclick()
  await edit.getByTitle("左", { exact: true }).click()
  await edit.getByRole("button", { name: "確定" }).click()
  await expect(edit).toBeHidden()
  await expect(flipped).toHaveCount(1)
})

test.describe("暗い紙", () => {
  test.use({
    books: [
      testBook("b1", "図", [
        testPage(DRAWING, "p1", {
          items: [
            { id: "h", item: "@matomezu/art:shape-human", x: 40, y: 40, w: 120, h: 80, props: { caption: "" } },
            { id: "s", item: "@matomezu/art:shape-person", x: 240, y: 40, w: 120, h: 80, props: { caption: "" } },
          ],
        }),
      ]),
    ],
  })

  test("人には暗い紙でだけ、線より太い明るい縁が下に付き、線の色がテーマで決まるスティックマンには付かない", async ({
    page,
  }) => {
    await openFirstBook(page)
    // 絵の一番下に描く部品の、線の色と太さ
    const lowest = (n: number) =>
      items(page)
        .nth(n)
        .locator("svg [data-part]")
        .first()
        .evaluate(e => [getComputedStyle(e).stroke, Number(/[\d.]+/.exec(getComputedStyle(e).strokeWidth)?.[0])])
    expect(await lowest(0)).toEqual(["rgb(22, 46, 74)", 1.7])
    const parts = await items(page).nth(1).locator("svg [data-part]").count()
    await aiWrite(page, {
      action: "@matomezu/base:page-update",
      on: { page: "p1" },
      args: { settings: { "@matomezu/base:page-paper-color": "#101e2b" } },
    })
    await expect.poll(() => lowest(0)).toEqual(["rgb(223, 232, 241)", 3.6])
    await expect(items(page).nth(1).locator("svg [data-part]")).toHaveCount(parts)
  })
})

test("鳥は種類と配色と向きを選んで置け、編集で選び直すと決める前から紙の絵が替わる", async ({ page }) => {
  await addFromPanel(page, "鳥")
  const add = page.getByRole("dialog", { name: "鳥の追加" })
  await add.getByTitle("インコ", { exact: true }).click()
  await add.getByTitle("左", { exact: true }).click()
  await add.getByLabel("キャプション").fill("案内役")
  await add.getByRole("button", { name: "追加" }).click()
  await expect(add).toBeHidden()
  const bird = items(page).first()
  await expect(bird).toContainText("案内役")
  const look = () =>
    bird
      .locator("svg")
      .first()
      .evaluate(svg => svg.querySelector("g")?.innerHTML ?? "")
  await expect.poll(look).toContain("<path")
  const inko = await look()

  await bird.dblclick()
  const edit = page.getByRole("dialog", { name: "鳥の編集" })
  await expect(edit.getByRole("radio", { name: "インコ", exact: true })).toBeChecked()
  await expect(edit.getByRole("radio", { name: "左", exact: true })).toBeChecked()
  await edit.getByTitle("ホンフクロウ", { exact: true }).click()
  await expect.poll(look).not.toBe(inko)
  await edit.getByRole("button", { name: "キャンセル" }).click()
  await expect.poll(look).toBe(inko)
})
