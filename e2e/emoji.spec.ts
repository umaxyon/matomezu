// 絵文字: 紙の上の文字の絵文字は、選んだ絵文字セット（既定 Noto）の絵を 1em の箱に描く。字は箱の中にそのまま残る
import { BOOK_SCREEN_URL, expect, type Page, test } from "./fixtures"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { addList, addRow } from "./helpers/list"
import { rightSidePanel } from "./helpers/note"
import { addBox, items } from "./helpers/paper"
import { openGeneral } from "./helpers/settings"
import { pickFromMenu } from "./helpers/stage-menu"

test("リストの行のキャプションと本文の絵文字は Noto の絵で 1em に描き、字は残る", async ({ page }) => {
  await page.goto(BOOK_SCREEN_URL)
  const list = await addList(page, "発表")
  await addRow(page, list, "準備 👍🏽", "当日 🎉")
  const row = list.getByRole("listitem")
  await expect(row).toHaveText("準備 👍🏽当日 🎉")
  const party = row.getByText("🎉", { exact: true })
  await expect(party).toHaveCSS("background-image", /files\/base\/emoji\/noto\/emoji_u1f389\.svg/)
  await expect(row.getByText("👍🏽", { exact: true })).toHaveCSS(
    "background-image",
    /files\/base\/emoji\/noto\/emoji_u1f44d_1f3fd\.svg/,
  )
  const box = await party.boundingBox()
  const size = await party.evaluate(e => Number.parseFloat(getComputedStyle(e).fontSize))
  expect(box?.width).toBeCloseTo(size, 0)
})

test("グラフの項目の名前の絵文字は、透明に残した字の所に 1em の絵を重ねる", async ({ page }) => {
  await page.goto(BOOK_SCREEN_URL)
  await pickFooterMenuTool(page, "データ")
  const paper = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  await page.mouse.click(paper.x + 120, paper.y + 120)
  const data = page.locator("[data-item]").filter({ has: page.locator("[data-empty]") })
  await data.dblclick()
  const dialog = page.getByRole("dialog", { name: "データの編集" })
  for (let i = 0; i < 2; i++) await dialog.getByRole("button", { name: "＋ 列を足す" }).click()
  await dialog.getByLabel("列の名前").nth(0).fill("花")
  await dialog.getByLabel("列の型").nth(0).selectOption("text")
  await dialog.getByLabel("列の名前").nth(1).fill("数")
  for (let i = 0; i < 2; i++) await dialog.getByRole("button", { name: "＋ 行を足す" }).click()
  const cells = dialog.locator("tbody input")
  for (const [i, v] of ["桜 🌸", "3", "梅", "5"].entries()) await cells.nth(i).fill(v)
  await dialog.getByLabel("見た目").selectOption("bar")
  await dialog.getByRole("button", { name: "確定" }).click()
  const categories = page.getByRole("img", { name: "棒グラフ" }).locator("[data-categories]")
  await expect(categories.locator("text").first()).toHaveText("桜 🌸")
  const picture = categories.locator("image")
  await expect(picture).toHaveAttribute("href", /files\/base\/emoji\/noto\/emoji_u1f338\.svg/)
  const kept = categories.locator("tspan")
  await expect(kept).toHaveAttribute("fill-opacity", "0")
  const [p, k] = [(await picture.boundingBox())!, (await kept.boundingBox())!]
  expect(Math.abs(p.x + p.width / 2 - (k.x + k.width / 2))).toBeLessThan(2)
  expect(Math.abs(p.y + p.height / 2 - (k.y + k.height / 2))).toBeLessThan(3)
})

test("絵文字の絵が読めなくても、字を見せて印刷を待たせない", { tag: "@chromium" }, async ({ page }) => {
  await page.route("**/files/base/emoji/**", route => route.abort())
  await page.addInitScript(() => {
    const w = window as unknown as { printed: number; print: () => void }
    w.printed = 0
    w.print = () => {
      w.printed++
    }
  })
  await page.goto(BOOK_SCREEN_URL)
  await addBox(page, 200, 150, "刷る 🎉")
  const glyph = page.locator("[data-item]").getByText("🎉", { exact: true })
  await expect(glyph).toHaveCSS("background-image", "none")
  await expect(glyph).not.toHaveCSS("color", "rgba(0, 0, 0, 0)")
  await pickFromMenu(page, "印刷プレビュー")
  await expect(rightSidePanel(page)).toContainText("印刷プレビュー")
  await rightSidePanel(page).getByRole("button", { name: "印刷", exact: true }).click()
  await expect(async () =>
    expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1),
  ).toPass()
  await expect(page.locator("[data-print-output]").getByText("🎉", { exact: true })).toHaveCount(1)
})

// 箱を置き、そのブロックをダブルクリックして、字を消して書き始める（書く入力Formを返す）
async function writeInBox(page: Page) {
  await page.goto(BOOK_SCREEN_URL)
  await addBox(page, 200, 150, "x")
  await items(page).locator("[data-block]").dblclick()
  const writer = page.getByLabel("ブロックを書く")
  await expect(writer).toBeFocused()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.press("Delete")
  return writer
}

test(": と英字 2 字で、書いている所の下に絵文字の入力サジェストを Noto の絵で出し、Enter で選ぶと : と名前を絵文字に置き換え、最近使った物に入れる", async ({
  page,
}) => {
  const writer = await writeInBox(page)
  await page.keyboard.type("発表 :tad")
  const list = page.getByRole("listbox")
  await expect(list.getByRole("option").first()).toContainText(":tada:")
  await expect(list.getByText("🎉", { exact: true }).first()).toHaveCSS(
    "background-image",
    /files\/base\/emoji\/noto\/emoji_u1f389\.svg/,
  )
  await page.keyboard.press("Enter")
  await expect(writer).toHaveText("発表 🎉")
  await expect(list).toBeHidden()
  await page.keyboard.type(" 10:30")
  await expect(list).toBeHidden()
  await page.keyboard.press("ControlOrMeta+;")
  const recent = page.getByRole("dialog", { name: "絵文字" }).getByRole("region", { name: "最近使った物" })
  await expect(recent.getByRole("button").first()).toHaveText("🎉")
})

test("Mod+; で絵文字パネルを開き、探す入力Form で引いて ↓ と Enter で挿すと閉じて書く所に戻る。次に開くと最近使った物の頭に出る。開いても絵は見えている所だけ読む（旗の節は読まない）", async ({
  page,
}) => {
  const pictures: string[] = []
  page.on("request", r => {
    if (r.url().includes("/files/base/emoji/")) pictures.push(r.url())
  })
  const writer = await writeInBox(page)
  await page.keyboard.type("昼は")
  await page.keyboard.press("ControlOrMeta+;")
  const panel = page.getByRole("dialog", { name: "絵文字" })
  const search = panel.getByLabel("探す")
  await expect(search).toBeFocused()
  await expect(panel.getByRole("button", { name: "笑顔" }).first()).toBeVisible()
  expect(pictures.filter(u => /emoji_u1f1[ef][0-9a-f]_1f1/.test(u))).toEqual([])
  await page.keyboard.type("寿司")
  await expect(panel.getByRole("region", { name: "探した結果" }).getByRole("button")).toHaveCount(1)
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await expect(panel).toBeHidden()
  await expect(writer).toBeFocused()
  await expect(writer).toHaveText("昼は🍣")
  await page.keyboard.press("ControlOrMeta+;")
  const recent = panel.getByRole("region", { name: "最近使った物" })
  await expect(recent.getByRole("button").first()).toHaveText("🍣")
  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()
  await expect(writer).toBeFocused()
})

test("肌色を選ぶと、一覧の字をその肌色で書いて覚え、設定画面の「全体」にも 6 つの選択肢で出る。選んだら焦点は肌色のボタンに戻り、Esc でパネルを閉じる", async ({
  page,
}) => {
  const writer = await writeInBox(page)
  await page.keyboard.press("ControlOrMeta+;")
  const panel = page.getByRole("dialog", { name: "絵文字" })
  const skin = panel.getByRole("button", { name: "肌色", exact: true })
  await skin.click()
  await panel.getByRole("group", { name: "肌色" }).getByRole("button", { name: "中間" }).click()
  await expect(skin).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()
  await expect(writer).toBeFocused()
  await page.keyboard.press("ControlOrMeta+;")
  await panel.getByLabel("探す").fill("いいね")
  await expect(panel.getByRole("region", { name: "探した結果" }).getByRole("button").first()).toHaveText("👍🏽")
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
  const general = await openGeneral(page)
  const tone = general.getByLabel("絵文字の肌色")
  await expect(tone).toHaveValue("medium")
  await expect(tone.locator("option")).toHaveCount(6)
})

test("1 行の入力Form の 😀 は右の端の少し内側の縦の真ん中に出る。translate のあるダイアログでも、😀 とパネルは入力Form に付く", async ({
  page,
}) => {
  await page.goto(BOOK_SCREEN_URL)
  await pickFooterMenuTool(page, "データ")
  const paper = (await page.getByRole("img", { name: "紙" }).boundingBox())!
  await page.mouse.click(paper.x + 120, paper.y + 120)
  await page
    .locator("[data-item]")
    .filter({ has: page.locator("[data-empty]") })
    .dblclick()
  const dialog = page.getByRole("dialog", { name: "データの編集" })
  await dialog.getByRole("button", { name: "＋ 列を足す" }).click()
  // translate のあるダイアログ（窓に固定して置く物は、そのダイアログを基準に置かれる）
  await dialog.evaluate(d => {
    ;(d as HTMLElement).style.translate = "60px 30px"
  })
  const field = dialog.getByLabel("列の名前").first()
  await field.focus()
  // 入力Form の補助のボタンの並びはダイアログの最後に置く（前のは装飾の帯の 😀）
  const button = dialog.getByRole("button", { name: "絵文字", exact: true }).last()
  const sits = async () => {
    const f = (await field.boundingBox())!
    const b = (await button.boundingBox())!
    expect(b.x + b.width).toBeLessThan(f.x + f.width)
    expect(b.x + b.width).toBeGreaterThan(f.x + f.width - 10)
    expect(b.y + b.height / 2).toBeCloseTo(f.y + f.height / 2, 0)
  }
  await expect(button).toBeVisible()
  await sits()
  await page.keyboard.press("Control+;")
  const pop = page.getByRole("dialog", { name: "絵文字" })
  await expect(pop).toBeVisible()
  const f = (await field.boundingBox())!
  const p = (await pop.boundingBox())!
  expect(p.x).toBeCloseTo(f.x, 0)
  // 下に入らなければ上に開く
  expect(p.y >= f.y + f.height || p.y + p.height <= f.y).toBe(true)
})
