import { expect, type Page, test } from "./fixtures"
import { stillBox } from "./helpers/motion"
import { onPaper } from "./helpers/paper"
import { backToBook, openSettings } from "./helpers/settings"
import { lowerLibrary, openWith, splitWith } from "./helpers/split"
import { pickFromMenu } from "./helpers/stage-menu"
import { picker, pickTool } from "./helpers/tool-picker"
import { openFirstBook } from "./helpers/url"

async function longPress(page: Page, at: { x: number; y: number }) {
  await page.mouse.move(at.x, at.y)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
}

test("ページの左下の道具の切り替えに乗せると吹き出しが上に出る。紙の上で右ボタンを長押しすると、ポインタの近くに右プレスメニューが出て、右クリックのメニューは出ない。ハンドを押すとハンドになる", async ({
  page,
}) => {
  await openFirstBook(page)
  const tools = page.locator('button[data-tool][data-fill="false"]')
  await tools.hover()
  const toolsTip = tools.locator("xpath=..").getByText("選択ツール(右プレス)", { exact: true })
  await expect(toolsTip).toBeVisible()
  expect((await toolsTip.boundingBox())!.y + 1).toBeLessThan((await tools.boundingBox())!.y)
  const at = await onPaper(page, 400, 300)
  await longPress(page, at)
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(picker(page).locator(":scope > button:not([data-menu-command])")).toHaveCount(4) // 道具 4 つ（ミニマップのボタンは無い）
  await expect(picker(page).getByRole("button", { name: "選択ツール" })).toHaveAttribute("aria-pressed", "true")
  // ポインタを真ん中にした輪の上側。組の初めの道具（選択）と鳥が上に並び、ハンドは選択の左下、用語は鳥の右下
  const box = async (name: string) => (await picker(page).getByRole("button", { name }).boundingBox())!
  const select = await box("選択ツール")
  const bird = await box("鳥ツール")
  const hand = await box("ハンドツール")
  const term = await box("用語")
  expect(select.y + select.height).toBeLessThan(at.y)
  expect(Math.abs(select.y - bird.y)).toBeLessThan(1)
  expect(select.x + select.width / 2).toBeLessThan(at.x)
  expect(bird.x + bird.width / 2).toBeGreaterThan(at.x)
  expect(hand.x).toBeLessThan(select.x)
  expect(hand.y).toBeGreaterThan(select.y)
  expect(term.x).toBeGreaterThan(bird.x)
  expect(term.y).toBeGreaterThan(bird.y)
  // ミニマップは最初から、輪の上に出ている
  const map = (await picker(page).locator("[data-minimap=picker]").boundingBox())!
  expect(map.y + map.height).toBeLessThan(select.y)
  // 乗った道具の名前は、輪の外側の横に出る（ミニマップに重ならない）
  await page.mouse.move(select.x + select.width / 2, select.y + select.height / 2)
  const tip = picker(page).getByText("選択ツール", { exact: true })
  await expect(tip).toBeVisible()
  await expect
    .poll(async () => select.x - ((await tip.boundingBox())!.x + (await tip.boundingBox())!.width))
    .toBeGreaterThanOrEqual(0)
  expect((await tip.boundingBox())!.y).toBeGreaterThan(map.y + map.height)
  await pickTool(page, "ハンドツール")
  await expect(picker(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "ハンドツール" })).toBeVisible()
})

test("右クリックのメニューの一番上の「右プレスメニュー」を押すと、メニューを閉じて右プレスメニューが出る", async ({
  page,
}) => {
  await openFirstBook(page)
  const at = await onPaper(page, 400, 300)
  await page.mouse.click(at.x, at.y, { button: "right" })
  const menu = page.getByRole("menu")
  const row = menu.getByRole("menuitem").first()
  await expect(row).toHaveText(/^右プレスメニュー/)
  const r = (await row.boundingBox())!
  await row.click()
  await expect(menu).toHaveCount(0)
  await expect(picker(page)).toBeVisible()
  // 出る所は最後のポインタの位置（押した行の所）
  const middle = (await picker(page).getByRole("button", { name: "選択ツール" }).boundingBox())!
  expect(Math.abs(middle.x + middle.width / 2 - (r.x + r.width / 2))).toBeLessThan(30)
  await page.keyboard.press("Escape")
  await expect(picker(page)).toHaveCount(0)
})

test("広がる前に左クリックしても、ポインタの所なら閉じるだけで道具は替わらず、アイコンの定位置ならその道具になる", async ({
  page,
}) => {
  await openFirstBook(page)
  const at = await onPaper(page, 400, 300)
  // 広がり始める前で止めて、開いてすぐの様子にする
  const freeze = () =>
    picker(page).evaluate(el => {
      for (const a of el.getAnimations({ subtree: true })) a.pause()
    })
  await longPress(page, at)
  await page.mouse.up({ button: "right" })
  await freeze()
  await page.mouse.click(at.x, at.y)
  await expect(picker(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "選択ツール" })).toBeVisible()

  await longPress(page, at)
  await page.mouse.up({ button: "right" })
  await freeze()
  const hand = (await picker(page).getByRole("button", { name: "ハンドツール" }).boundingBox())!
  await page.mouse.click(hand.x + hand.width / 2, hand.y + hand.height / 2)
  await expect(picker(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "ハンドツール" })).toBeVisible()
})

test("短い右クリックはメニューを出す。押している間に動けば長押しにならず、離したときにメニューが出る", async ({
  page,
}) => {
  await page.clock.install()
  await openFirstBook(page)
  const at = await onPaper(page, 400, 300)
  await page.mouse.click(at.x, at.y, { button: "right" })
  await expect(page.getByRole("menu")).toBeVisible()
  await page.keyboard.press("Escape")
  await page.mouse.move(at.x, at.y)
  await page.mouse.down({ button: "right" })
  await page.mouse.move(at.x + 20, at.y, { steps: 3 })
  // 長押しの時間が過ぎても出ない
  await page.clock.runFor(1000)
  await expect(picker(page)).toHaveCount(0)
  await page.mouse.up({ button: "right" })
  await expect(page.getByRole("menu")).toBeVisible()
})

test("Escape・離れる・外を押すと閉じる。Space で開いて、もう一度 Space で閉じる", async ({ page }) => {
  await openFirstBook(page)
  const at = await onPaper(page, 400, 300)
  await longPress(page, at)
  await page.mouse.up({ button: "right" })
  await page.keyboard.press("Escape")
  await expect(picker(page)).toHaveCount(0)

  await longPress(page, at)
  await page.mouse.up({ button: "right" })
  await page.mouse.move(at.x + 300, at.y + 200, { steps: 5 })
  await expect(picker(page)).toHaveCount(0)

  await longPress(page, at)
  await page.mouse.up({ button: "right" })
  await page.mouse.click(at.x + 120, at.y + 30) // 右プレスボタン（ポインタの下）の外
  await expect(picker(page)).toHaveCount(0)

  await page.mouse.move(at.x, at.y)
  await page.keyboard.press("Space")
  await expect(picker(page)).toBeVisible()
  const select = (await picker(page).getByRole("button", { name: "選択ツール" }).boundingBox())!
  expect(Math.abs(select.y + select.height - at.y)).toBeLessThan(60)
  await page.keyboard.press("Space")
  await expect(picker(page)).toHaveCount(0)
})

test("分けて別の図面を開いても、道具は左右で同じ。左でハンドにすると右もハンドになる", async ({ page }) => {
  await openFirstBook(page)
  await splitWith(page, "週次の振り返り")
  const stages = page.getByRole("region", { name: "ステージ" })
  await expect(page.getByRole("img", { name: "紙" })).toHaveCount(2)
  const left = (await page.getByRole("img", { name: "紙" }).first().boundingBox())!
  await longPress(page, { x: left.x + 200, y: left.y + 200 })
  await page.mouse.up({ button: "right" })
  await pickTool(page, "ハンドツール")
  await expect(stages.nth(0)).toHaveAttribute("data-tool", "@matomezu/base:hand")
  await expect(stages.nth(1)).toHaveAttribute("data-tool", "@matomezu/base:hand")
  await expect(page.getByRole("button", { name: "ハンドツール" })).toHaveCount(2)
})

test("設定で長押しの時間を 500 ミリ秒にすると、300 ミリ秒では右プレスメニューが出ず、500 ミリ秒を過ぎると出る", async ({
  page,
}) => {
  await page.clock.install()
  await openFirstBook(page)
  await openWith(page, "週次の振り返り")
  await openSettings(page)
  await page.getByLabel("右プレスメニューを出す長押しの時間（ミリ秒）").selectOption("500")
  await expect(page.getByLabel("右プレスメニューを出す長押しの時間（ミリ秒）")).toHaveValue("500")
  await page.keyboard.press("Escape")
  await backToBook(page)
  const at = await onPaper(page, 400, 300)
  await page.mouse.move(at.x, at.y)
  // 押してからの時間を runFor だけで進める（時計が流れたままだと、負荷の重い間に 500 ミリ秒を過ぎる）
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000)
  await page.mouse.down({ button: "right" })
  await page.clock.runFor(350)
  await expect(picker(page)).toHaveCount(0)
  await page.clock.runFor(200)
  await expect(picker(page)).toBeVisible()
})

test("ブックの紙で長押しすると、輪の下側に右プレスボタンが並び、郵便箱を押すとコントロールセンターの郵便箱になる。戻るとブックに戻る", async ({
  page,
}) => {
  await openFirstBook(page)
  const at = await onPaper(page, 400, 300)
  await longPress(page, at)
  await page.mouse.up({ button: "right" })
  const names = [
    "コントロールセンターの郵便箱を開く",
    "コントロールセンターの書庫を開く",
    "コントロールセンターのプロジェクトを開く",
  ]
  const boxes = await Promise.all(
    names.map(async name => (await picker(page).getByRole("button", { name }).boundingBox())!),
  )
  // 輪の下側に、真ん中のボタンがポインタの真下に来るよう並ぶ
  for (const b of boxes) expect(b.y).toBeGreaterThan(at.y)
  expect(boxes[1]!.y).toBeGreaterThan(boxes[0]!.y)
  expect(Math.abs(boxes[1]!.x + boxes[1]!.width / 2 - at.x)).toBeLessThan(1)
  for (const name of names)
    await expect(picker(page).getByRole("button", { name })).toHaveAttribute("aria-pressed", "false")
  expect(boxes[0]!.x).toBeLessThan(boxes[1]!.x)
  await picker(page).getByRole("button", { name: names[0]! }).click()
  await expect(picker(page)).toHaveCount(0)
  await expect(page.getByRole("region", { name: "郵便箱" })).toBeVisible()
  await expect(page.getByRole("button", { name: "郵便箱", exact: true })).toHaveAttribute("aria-pressed", "true")
  await page.goBack()
  await expect(page.getByRole("img", { name: "紙" }).first()).toBeVisible()
  await expect(page.getByRole("region", { name: "郵便箱" })).toBeHidden()
})

test("ブックの横に開いた書庫のスクリーンでは右の長押しで、道具を使わないコントロールセンターの郵便箱では Space で、右プレスボタンだけがポインタの下に横に並び（Escape で閉じる）、郵便箱・書庫を押すとコントロールセンターのその画面になる", async ({
  page,
}) => {
  await openFirstBook(page)
  // ブックの横に開いた書庫のスクリーン（道具を使わない）で右の長押し
  await pickFromMenu(page, "書庫を開く", 0)
  const lower = lowerLibrary(page).first()
  await stillBox(lower)
  const shelf = (await lower.boundingBox())!
  const pressed = { x: shelf.x + shelf.width / 2, y: shelf.y + 10 }
  await longPress(page, pressed)
  await page.mouse.up({ button: "right" })
  await expect(picker(page).locator(":scope > button:not([data-menu-command])")).toHaveCount(0)
  expect((await picker(page).locator(":scope > button[data-menu-command]").first().boundingBox())!.y).toBeGreaterThan(
    pressed.y,
  )
  // Escape で閉じても、書庫のスクリーンは開いたまま
  await page.keyboard.press("Escape")
  await expect(picker(page)).toHaveCount(0)
  await expect(lower).toBeVisible()
  await longPress(page, pressed)
  await page.mouse.up({ button: "right" })
  await picker(page).getByRole("button", { name: "コントロールセンターの郵便箱を開く" }).click()
  const mailbox = page.getByRole("region", { name: "郵便箱" })
  await expect(mailbox).toBeVisible()
  const box = (await mailbox.boundingBox())!
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(at.x, at.y)
  await page.keyboard.press("Space")
  await expect(picker(page)).toBeVisible()
  await expect(picker(page).locator(":scope > button:not([data-menu-command])")).toHaveCount(0)
  await expect(picker(page).locator(":scope > button[data-menu-command]")).toHaveCount(3)
  const library = picker(page).getByRole("button", { name: "コントロールセンターの書庫を開く" })
  expect((await library.boundingBox())!.y).toBeGreaterThan(at.y)
  await library.click()
  await expect(picker(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "書庫", exact: true }).first()).toHaveAttribute("aria-pressed", "true")
})
