// 道具を使うスクリーン（コントロールセンターのプロジェクトの所）の鳥の道具: 右の長押しの右プレスメニューから鳥ツールにし、チケットカードを押すと、
// そのチケットに付ける伝言のスタンドが出て、付けた伝言はチケットカードのそばに出る。鳥の間も、Enter はチケットを開き、Space はスタンドを出す。ストーリーの地図のストーリーカードも同じ
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { noteStand, noteText, tellStand } from "./helpers/note"
import { storedRecords } from "./helpers/stored"
import { boardEntered, showStoryMap } from "./helpers/taskboard"
import { picker, pickTool } from "./helpers/tool-picker"
import { CONTROL_CENTER_URL } from "./helpers/url"

type Row = { id: string; name: string; lanes?: { kind: string; id: string }[] }

// プロジェクトとチケット 1 枚を足して、プロジェクトボードを出す
async function boardWithTicket(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  expect((await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: {} })).ok).toBe(true)
  const project = (await storedRecords<Row>(page.request, "@matomezu/taskboard:project"))[0]!
  const lane = project.lanes!.find(l => l.kind === "lane")!.id
  const name = "鳥で伝えるチケット"
  const added = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: project.id, name, lane },
  })
  expect(added.ok).toBe(true)
  const board = page.locator(`[data-board="${project.id}"]`)
  const card = board.locator("[data-card]", { hasText: name })
  await expect(card).toBeVisible()
  return { board, card }
}

// 物の無い所 at で右ボタンを長押しし、右プレスメニューから鳥ツールにする
async function pickBird(page: Page, at: { x: number; y: number }) {
  await page.mouse.move(at.x, at.y)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)
}

test("プロジェクトボードで Space を押すと、右プレスメニューがポインタの近くに出て、アイコンまで動いて押せる", async ({
  page,
}) => {
  const { board, card } = await boardWithTicket(page)
  const box = await boardEntered(board)
  const at = { x: box.x + box.width - 60, y: box.y + box.height - 60 }
  await page.mouse.click(at.x, at.y)
  await page.keyboard.press("Space")
  await expect(picker(page)).toBeVisible()
  const bird = picker(page).getByRole("button", { name: "鳥ツール" })
  await expect(bird.locator("svg")).toHaveCSS("width", "28px")
  const b = (await bird.boundingBox())!
  expect(Math.hypot(b.x + b.width / 2 - at.x, b.y + b.height / 2 - at.y)).toBeLessThan(120)
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 })
  await bird.click()
  await expect(picker(page)).toHaveCount(0)
  await expect(card).toHaveCSS("cursor", /url\(.*\) 2 2, default/)
  await card.click()
  await expect(tellStand(page)).toBeVisible()
})

test("プロジェクトボードで鳥ツールにしてチケットカードを押すと、伝言のスタンドが出て、付けた伝言はチケットカードのそばに出て、押すと開く", async ({
  page,
}) => {
  const { board, card } = await boardWithTicket(page)
  const box = await boardEntered(board) // 入る間に測ると、ボードの外を押す
  await pickBird(page, { x: box.x + box.width - 20, y: box.y + box.height - 20 })
  await card.click()
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("ここを見て")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  // 吹き出しが、チケットカードの右に出る。押すと、その伝言を開いたスタンドが出る
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("ここを見て")
  const at = (await card.boundingBox())!
  expect((await bubble.boundingBox())!.x).toBeGreaterThan(at.x + at.width / 2)
  await bubble.click()
  await expect(noteText(noteStand(page))).toHaveValue("ここを見て")
})

test("郵便箱に替えるとチケットカードの伝言の吹き出しは消え、プロジェクトに戻ると、滑り込み終えたカードのそばに出る（開いたスタンドと同じ高さ）", async ({
  page,
}) => {
  const { board, card } = await boardWithTicket(page)
  const box = await boardEntered(board)
  await pickBird(page, { x: box.x + box.width - 20, y: box.y + box.height - 20 })
  await card.click()
  await noteText(tellStand(page)).fill("戻っても同じ所")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toBeVisible()
  // 郵便箱の画面の間は、後ろに描いたままのボードのカードの吹き出しを出さない
  await page.getByRole("button", { name: "郵便箱", exact: true }).click()
  await expect(page.getByRole("region", { name: "郵便箱" })).toBeVisible()
  await expect(bubble).toHaveCount(0)
  // 戻ると、滑り込みの途中の位置に残らず、カードの右の、開いたスタンドと同じ高さに出る
  await page.getByLabel("プロジェクト", { exact: true }).click()
  await expect(bubble).toBeVisible()
  await bubble.click()
  await expect(noteStand(page)).toBeVisible()
  const opened = (await noteStand(page).boundingBox())!
  const stand = page.locator("[data-stand]", { has: bubble })
  await expect.poll(async () => Math.abs((await stand.boundingBox())!.y - opened.y)).toBeLessThan(1)
})

test("鳥ツールの間も、チケットカードで Enter はチケットを開き、Space は伝言のスタンドを出す", async ({ page }) => {
  const { board, card } = await boardWithTicket(page)
  const box = await boardEntered(board) // 入る間に測ると、ボードの外を押す
  await pickBird(page, { x: box.x + box.width - 20, y: box.y + box.height - 20 })
  await card.focus()
  await page.keyboard.press("Space")
  await expect(tellStand(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(tellStand(page)).toHaveCount(0)
  await card.focus()
  await page.keyboard.press("Enter")
  await expect(page.locator("[data-folded][data-locked]")).toBeVisible() // チケットスクリーン
  await expect(tellStand(page)).toHaveCount(0)
})

test("チケットスクリーンでも、鳥ツールで頭の行（番号とタグ）を押すと、そのチケットに付ける伝言のスタンドが出て、付けた伝言の吹き出しが出る", async ({
  page,
}) => {
  const { card } = await boardWithTicket(page)
  await card.focus()
  await page.keyboard.press("Enter")
  const screen = page.getByRole("region", { name: "チケット" })
  await expect(screen.locator("[data-anchor]")).toBeVisible()
  const box = (await screen.boundingBox())!
  // 画面に見えている所の下の端で長押しする（スクリーンは窓より下まで伸びる）
  const bottom = Math.min(box.y + box.height, page.viewportSize()!.height)
  await pickBird(page, { x: box.x + box.width / 4, y: bottom - 20 })
  const head = screen.locator("[data-anchor]").first()
  await head.click()
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("画面から")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "伝言を開く" }).filter({ hasText: "画面から" }).first()).toBeVisible()
})

test("ストーリーの地図でも、鳥ツールでストーリーカードを押すか Space で、そのストーリーに付ける伝言のスタンドが出る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  expect((await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: {} })).ok).toBe(true)
  const project = (await storedRecords<Row>(page.request, "@matomezu/taskboard:project"))[0]!
  const name = "鳥で伝えるストーリー"
  expect(
    (await aiPerform(page, { action: "@matomezu/taskboard:story-add", args: { project: project.id, name } })).ok,
  ).toBe(true)
  const board = page.locator(`[data-board="${project.id}"]`)
  await showStoryMap(board)
  const card = board.locator("[data-story-card]", { hasText: name })
  await expect(card).toBeVisible()
  const box = await boardEntered(board) // 入る間に測ると、ボードの外を押す
  await pickBird(page, { x: box.x + box.width - 20, y: box.y + box.height - 20 })
  await card.click()
  await expect(tellStand(page)).toBeVisible()
  // 押しても選ばない
  await expect(card).toHaveAttribute("aria-pressed", "false")
  await page.keyboard.press("Escape")
  await expect(tellStand(page)).toHaveCount(0)
  await card.focus()
  await page.keyboard.press("Space")
  await expect(tellStand(page)).toBeVisible()
  await expect(card).toHaveAttribute("aria-pressed", "false")
})

test("ストーリーの地図の右の詳細の中を鳥ツールで囲むと、中に全部入る物が無くても詳細に付ける伝言のスタンドが出て、囲んだ字が引用で入る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  expect((await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: {} })).ok).toBe(true)
  const project = (await storedRecords<Row>(page.request, "@matomezu/taskboard:project"))[0]!
  const name = "囲んで伝えるストーリー"
  expect(
    (await aiPerform(page, { action: "@matomezu/taskboard:story-add", args: { project: project.id, name } })).ok,
  ).toBe(true)
  const board = page.locator(`[data-board="${project.id}"]`)
  await showStoryMap(board)
  const card = board.locator("[data-story-card]", { hasText: name })
  await card.click()
  const side = board.getByRole("complementary", { name: "ストーリー", exact: true })
  const nameText = side.getByText(name, { exact: true })
  await expect(nameText).toBeVisible()
  const box = await boardEntered(board)
  await pickBird(page, { x: box.x + 20, y: box.y + box.height - 20 })
  // 名前の字を囲む（詳細の中だけ。中に全部入る、アンカーの付いた物は無い）
  const at = (await nameText.boundingBox())!
  await page.mouse.move(at.x - 2, at.y - 2)
  await page.mouse.down()
  await page.mouse.move(at.x + at.width + 2, at.y + at.height + 2, { steps: 5 })
  await page.mouse.up()
  const stand = tellStand(page)
  await expect(stand).toBeVisible()
  await expect(noteText(stand)).toHaveValue(new RegExp(`^> .*${name}`))
  await stand.getByRole("button", { name: "伝言", exact: true }).click()
  await expect(stand).toHaveCount(0)
  // 吹き出しは詳細のそばに出る（右に余地が無いので、窓の中へ寄せて詳細に重ねる）
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText(name)
  const at2 = (await bubble.boundingBox())!
  const shown = (await side.boundingBox())!
  expect(at2.x + at2.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  expect(at2.x + at2.width).toBeGreaterThan(shown.x)
})
