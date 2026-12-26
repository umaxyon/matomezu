import { expect, joinedAiAuth, test } from "./fixtures"
import { userPerform } from "./helpers/ai"
import { stillBox } from "./helpers/motion"
import { noteText, tellStand } from "./helpers/note"
import { onPaper } from "./helpers/paper"
import { storedRecords } from "./helpers/stored"
import { addProject } from "./helpers/taskboard"
import { picker, pickTool, toolNow } from "./helpers/tool-picker"
import { CONTROL_CENTER_URL, openFirstBook } from "./helpers/url"

test("ダイアログの上で右ボタンを長押しすると、道具だけの右プレスメニューがダイアログの上に出て、鳥を選ぶと開いた所の道具が鳥になり、ダイアログは開いたまま", async ({
  page,
}) => {
  await joinedAiAuth()
  await openFirstBook(page)
  const at = await onPaper(page, 600, 400)
  await page.mouse.click(at.x, at.y, { button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "基本設定…" }).click()
  const dialog = page.getByRole("dialog", { name: "基本設定" })
  await expect(dialog).toBeVisible()
  const head = (await dialog.getByRole("heading").boundingBox())!
  await page.mouse.move(head.x + head.width + 40, head.y + head.height / 2)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(picker(page).locator("[data-menu-command]")).toHaveCount(0) // 右プレスボタンは並べない
  await expect(picker(page).locator("[data-minimap]")).toHaveCount(0)
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await expect(picker(page).getByRole("button", { name: "鳥ツール" })).toHaveAttribute("aria-pressed", "true")
  // 鳥のレイヤーがダイアログの枠で受ける（枠に鳥のポインタが出る）
  await expect.poll(() => dialog.locator("[data-dialog-body]").evaluate(el => el.className)).toMatch(/held/)
  await page.keyboard.press("Escape")
  await expect(picker(page)).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await page.mouse.click(5, 5) // 外を押して閉じる
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => toolNow(page)).toContain("bird")
})

test("ダイアログの中のスクロールする並びを囲んで付けた伝言は、並びのスクロールに付いて動き、ほかのタブに替えると出ない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  await addProject(page)
  const project = (await storedRecords<{ id: string }>(page.request, "@matomezu/taskboard:project"))[0]!
  // 並びがスクロールするだけの数のレーンにする
  const lane = (i: number) => ({ kind: "lane", name: `並ぶレーン${i}`, prompt: "", cardSize: "inherit" })
  const updated = await userPerform(
    page,
    "@matomezu/taskboard:project-update",
    {
      lanes: [{ kind: "unsorted", shown: false }, ...Array.from({ length: 20 }, (_, i) => lane(i))],
      doneLane: "none",
      workingLane: "none",
    },
    { record: project.id },
  )
  expect(updated, JSON.stringify(updated)).toMatchObject({ ok: true })
  await page.locator(`[data-board="${project.id}"]`).getByRole("button", { name: "プロジェクト設定" }).click()
  const dialog = page.getByRole("dialog", { name: "プロジェクト設定" })
  await dialog.getByRole("tab", { name: "レーン" }).click()
  const row = dialog.locator('[title="並ぶレーン5"]')
  await row.scrollIntoViewIfNeeded()
  await stillBox(dialog)
  const head = (await dialog.getByRole("heading").first().boundingBox())!
  await page.mouse.move(head.x + head.width + 40, head.y + head.height / 2)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)
  const at = (await row.boundingBox())!
  await page.mouse.move(at.x + 4, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(at.x + 60, at.y + at.height + 20, { steps: 8 })
  await page.mouse.up()
  await noteText(tellStand(page)).fill("このレーンのここ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("このレーンのここ")
  const list = await row.evaluateHandle(el => {
    let box = el.parentElement!
    while (getComputedStyle(box).overflowY !== "auto") box = box.parentElement!
    return box
  })
  const scrolled = await list.evaluate(el => el.scrollTop)
  const before = (await stillBox(bubble)).y
  await list.evaluate((el, top) => el.scrollTo(0, top), scrolled + 24)
  expect(await list.evaluate(el => el.scrollTop)).toBe(scrolled + 24)
  await expect.poll(async () => Math.round((await bubble.boundingBox())?.y ?? 0)).toBe(Math.round(before - 24))
  await dialog.getByRole("tab", { name: "タグ" }).click()
  await expect(bubble).toHaveCount(0)
})
