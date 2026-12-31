// サービスアイコン: パネルから置く所でダイアログを開き、名前で探して選ぶ。キャプションには呼び名が入り、置いたあとも同じダイアログで絵を替えられる。
// 黒い線の絵は、暗い紙では暗い紙用の絵になる
import { DRAWING, testBook, testPage } from "../test/lineup"
import { expect, test } from "./fixtures"
import { aiWrite } from "./helpers/ai"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { items, paper } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

const ICON = "@matomezu/service-icon:shape-service-icon"
const placed = (id: string, icon: string, y: number) => ({
  id,
  item: ICON,
  x: 40,
  y,
  w: 100,
  h: 72,
  props: { icon: `@matomezu/aws-icons:${icon}`, caption: "", side: 64 },
})

test("名前で探して選ぶとキャプションに呼び名が入り、置いた絵を編集で替えると、書き換えた字は残る", async ({ page }) => {
  await openFirstBook(page)
  await pickFooterMenuTool(page, "形")
  const panel = page.getByRole("toolbar", { name: "ツール" }).getByRole("group", { name: "形" })
  await panel.getByRole("button", { name: "サービスアイコン" }).click()
  const p = (await paper(page).boundingBox())!
  await page.mouse.click(p.x + 200, p.y + 150)
  const add = page.getByRole("dialog", { name: "サービスアイコンを追加" })
  await expect(add.getByRole("button", { name: "追加" })).toBeDisabled()
  await add.getByRole("searchbox").fill("lambda")
  await add.getByRole("button", { name: "Lambda" }).click()
  await expect(add.getByLabel("キャプション")).toHaveText("Lambda")
  await add.getByRole("button", { name: "追加" }).click()
  await expect(add).toBeHidden()
  const item = items(page).first()
  await expect(item).toContainText("Lambda")
  await expect(item.locator("img")).toHaveJSProperty("naturalWidth", 64)

  await item.dblclick()
  const edit = page.getByRole("dialog", { name: "サービスアイコンを編集" })
  await edit.getByLabel("キャプション").fill("受付の処理")
  await edit.getByRole("searchbox").fill("fargate")
  await edit.getByRole("button", { name: "Fargate" }).click()
  await edit.getByRole("button", { name: "確定" }).click()
  await expect(edit).toBeHidden()
  await expect(item).toContainText("受付の処理")
})

test.describe("暗い紙", () => {
  test.use({
    books: [
      testBook("b1", "構成図", [
        testPage(DRAWING, "p1", { items: [placed("u", "users", 40), placed("l", "lambda", 160)] }),
      ]),
    ],
  })

  test("黒い線の絵は暗い紙用の絵に替わり、色の付いた絵は同じ絵のまま", async ({ page }) => {
    // 絵のファイルの名前は blob の URL から読めないので、描いた画素の並びで比べる
    const pixels = (n: number) =>
      items(page)
        .nth(n)
        .locator("img")
        .evaluate(async (img: HTMLImageElement) => {
          await img.decode()
          const c = document.createElement("canvas")
          c.width = img.naturalWidth
          c.height = img.naturalHeight
          const g = c.getContext("2d")!
          g.drawImage(img, 0, 0)
          return g.getImageData(0, 0, c.width, c.height).data.join()
        })
    await openFirstBook(page)
    const light = [await pixels(0), await pixels(1)]
    await aiWrite(page, {
      action: "@matomezu/base:page-update",
      on: { page: "p1" },
      args: { settings: { "@matomezu/base:page-paper-color": "#101e2b" } },
    })
    await expect.poll(() => pixels(0)).not.toBe(light[0])
    expect(await pixels(1)).toBe(light[1])
  })
})
