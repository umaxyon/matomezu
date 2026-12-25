// 道具を使うスクリーン（コントロールセンターのプロジェクトの所）の鳥ツール: 右の長押しの右プレスメニューから鳥ツールにし、チケットカードを押すと、
// そのチケットに付ける伝言のスタンドが出て、付けた伝言はチケットカードのそばに出る。鳥の間も、Enter はチケットを開き、Space はスタンドを出す。ストーリーの地図のストーリーカードも同じ
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { aiPerform, joinParticipant } from "./helpers/ai"
import { noteStand, noteText, tellStand, writeNote } from "./helpers/note"
import { storedRecords } from "./helpers/stored"
import { addProject, boardEntered, showStoryMap } from "./helpers/taskboard"
import { picker, pickTool } from "./helpers/tool-picker"
import { CONTROL_CENTER_URL } from "./helpers/url"

type Row = { id: string; name: string; lanes?: { kind: string; id: string }[] }

// プロジェクトとチケット 1 枚を足して、プロジェクトボードを出す
async function boardWithTicket(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  await addProject(page)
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

test("プロジェクトボードで鳥ツールにしてチケットカードを押すと、伝言のスタンドが出て、付けた伝言はチケットカードのそばに出て、開いて「隠す」と絵だけが残る", async ({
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
  await noteText(noteStand(page)).fill("再送前")
  await noteStand(page).getByRole("button", { name: "隠す" }).click()
  await expect(noteStand(page)).toHaveCount(0)
  const folded = page.locator("button[data-note]")
  await expect(folded).toBeVisible()
  await folded.click()
  await expect(noteText(noteStand(page))).toHaveValue("ここを見て")
  await noteStand(page).getByRole("button", { name: "表示", exact: true }).click()
  await expect(bubble).toBeVisible()
  await expect(noteStand(page)).toBeVisible()
})

test("プロジェクトボードのチケットカードに「示す」で付けたマークの鳥は、付けたカードの上の辺に乗り、「外す？」の「はい」で外れる", async ({
  page,
}) => {
  const { board, card } = await boardWithTicket(page)
  const box = await boardEntered(board)
  await pickBird(page, { x: box.x + box.width - 20, y: box.y + box.height - 20 })
  await card.click()
  await tellStand(page).getByRole("button", { name: "示す", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bird = page.getByRole("button", { name: "e2eへのマーク", exact: true })
  await expect(bird).toHaveCount(1)
  const at = (await card.boundingBox())!
  const stood = (await bird.boundingBox())!
  expect(Math.abs(stood.y + stood.height - at.y)).toBeLessThan(12)
  await bird.click()
  await page.getByRole("group", { name: "外す？" }).getByRole("button", { name: "はい" }).click()
  await expect(bird).toHaveCount(0)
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
  await addProject(page)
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
  await addProject(page)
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

// 物の無い所 from から to まで、押したまま動かして囲む
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
}

// 一番左のレーンに、列からはみ出るだけのチケットを足したプロジェクトボードと、そのプロジェクトのチケットを今の作業に持つワークルーム「とじ」
async function boardOverflowing(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  await addProject(page)
  const project = (await storedRecords<Row>(page.request, "@matomezu/taskboard:project"))[0]!
  const [first, second] = project.lanes!.filter(l => l.kind === "lane")
  for (let i = 0; i < 14; i++)
    expect(
      (
        await aiPerform(page, {
          action: "@matomezu/taskboard:ticket-add",
          args: { project: project.id, name: `並ぶカード${i}`, lane: first!.id },
        })
      ).ok,
    ).toBe(true)
  const { room, headers } = await joinParticipant(page, "とじ", {
    bird: "@matomezu/base:bird-kind-inko",
    ids: ["room-とじ"],
  })
  const added = await aiPerform(
    page,
    {
      action: "@matomezu/taskboard:ticket-add",
      args: { project: project.id, name: "今の作業のチケット", lane: second!.id, assignees: [room] },
    },
    headers,
  )
  expect(added.ok).toBe(true)
  const board = page.locator(`[data-board="${project.id}"]`)
  await expect(board.locator("[data-card]")).toHaveCount(15)
  await boardEntered(board)
}

test("ワークルームの枠を鳥ツールで囲むと、枠の後ろへスクロールで隠れたチケットカードは拾わず、引用は枠の字だけで、伝言はワークルームに付く", async ({
  page,
}) => {
  await boardOverflowing(page)
  const row = page.locator("[data-workroom]", { hasText: "とじ" })
  await expect(row).toContainText("今の作業のチケット")
  await row.click({ position: { x: 200, y: 20 } })
  const access = page.getByText("最終アクセス:").last()
  await expect(access).toBeVisible()
  const at = (await access.boundingBox())!
  const from = { x: at.x - 10, y: at.y - 30 }
  const to = { x: from.x + 520, y: from.y + 100 }
  // 列の中をスクロールすると見えるカードが、囲む四角の中の、ワークルームの枠の後ろにある
  const hidden = page.locator("[data-card]", { hasText: "並ぶカード4" })
  await hidden.evaluate((el, y) => {
    el.parentElement!.scrollTop += el.getBoundingClientRect().y - y
  }, from.y + 12)
  const behind = (await hidden.boundingBox())!
  expect(behind.y).toBeGreaterThan(from.y)
  expect(behind.y + behind.height).toBeLessThan(to.y)
  await pickBird(page, { x: 1200, y: 780 })
  await drag(page, from, to)
  await expect(tellStand(page)).toBeVisible()
  const quote = await noteText(tellStand(page)).inputValue()
  expect(quote).toContain("今の作業のチケット")
  expect(quote).toContain("> 最終アクセス:")
  expect(quote).not.toContain("並ぶカード")
  // 伝言はワークルームに付き、隠れたカードには付かない（隠れたカードに枠を付けない）
  await expect(tellStand(page)).toContainText("とじ")
  await expect(tellStand(page).getByRole("button", { name: "レーンを移す" })).toHaveCount(0)
  for (const frame of await page.locator("[data-anchor-frame]").all()) {
    const b = (await frame.boundingBox())!
    expect(b.y).toBeGreaterThanOrEqual(from.y - 1)
    expect(b.y + b.height).toBeLessThanOrEqual(to.y + 1)
  }
})

test("プロジェクトボードのカードを鳥ツールで囲むと、引用に後ろに重なった隠れた画面（書庫）の字は入らない", async ({
  page,
}) => {
  await boardOverflowing(page)
  const card = page.locator("[data-card]", { hasText: "並ぶカード13" })
  const a = (await card.boundingBox())!
  await pickBird(page, { x: 1200, y: 400 })
  await drag(page, { x: a.x - 4, y: a.y - 4 }, { x: a.x + a.width + 4, y: a.y + a.height + 4 })
  await expect(tellStand(page)).toBeVisible()
  const quote = await noteText(tellStand(page)).inputValue()
  expect(quote).toContain("> 並ぶカード13")
  expect(quote).not.toContain("書庫")
  expect(quote).not.toContain("ドキュメント")
})

test("レーンの中のスクロールで隠れたチケットカードの伝言は、レーンの縁に 1 つにまとまって数を出し、押すと近いカードから見せ、レーンごと隠れると画面の縁に出る", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 800 })
  const { board, card } = await boardWithTicket(page)
  const project = (await storedRecords<Row>(page.request, "@matomezu/taskboard:project"))[0]!
  const lane = project.lanes!.find(l => l.kind === "lane")!.id
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
    const args = { project: project.id, name: `後ろの札 ${n}`, lane }
    expect((await aiPerform(page, { action: "@matomezu/taskboard:ticket-add", args })).ok).toBe(true)
  }
  const cards = board.locator("[data-card]")
  await expect(cards).toHaveCount(13)
  await boardEntered(board)
  await writeNote(page, cards.nth(0), "一つ目", undefined, true)
  await writeNote(page, cards.nth(1), "二つ目", undefined, true)
  const pointer = page.locator("[data-mark-pointer]")
  await expect(pointer).toHaveCount(0)

  // レーンの中を下まで送ると、レーンの上の縁の真ん中に 2 件とまとまる
  const list = board
    .locator("[data-revealable]")
    .filter({ has: page.locator("[data-card]") })
    .last()
  await card.scrollIntoViewIfNeeded()
  await expect(pointer).toHaveCount(1)
  await expect(pointer).toHaveText("2")
  await expect(pointer).toHaveAccessibleName("隠れている 2 件のうち、一番近い物を見せる")
  const seen = (await list.boundingBox())!
  const at = (await pointer.boundingBox())!
  expect(Math.abs(at.y - seen.y - 4)).toBeLessThan(2)
  expect(Math.abs(at.x + at.width / 2 - (seen.x + seen.width / 2))).toBeLessThan(3)

  // 押すと、近い 2 枚目から順に見せる
  await pointer.click()
  await expect(pointer).toHaveText("1")
  await expect(cards.nth(1)).toBeInViewport()
  await pointer.click()
  await expect(pointer).toHaveCount(0)
  await expect(cards.nth(0)).toBeInViewport()

  // 窓を狭くしてレーンごと横へ隠すと、ボードの左の縁に出る
  // 狭い窓では左列がなくなる。先頭のレーン全体が隠れる幅まで狭める。
  await page.setViewportSize({ width: 420, height: 800 })
  await expect(page.locator('[data-compact-center="true"]')).toBeVisible()
  const lanes = board.locator("[data-lane-max]")
  await lanes.evaluate(el => {
    el.scrollLeft = el.scrollWidth
  })
  const side = (await lanes.boundingBox())!
  const first = (await lanes.locator("[data-lane]").first().boundingBox())!
  expect(first.x + first.width).toBeLessThanOrEqual(side.x)
  await expect(pointer).toHaveText("2")
  await expect.poll(async () => Math.abs((await pointer.boundingBox())!.x - side.x - 4)).toBeLessThan(2)
  await pointer.click()
  await expect(pointer).toHaveCount(0)
})

test("プロジェクトを 2 つ並べたボードで、レーンの中の物の無い所を囲んで付けた伝言は、レーンの中をスクロールすると一緒に動く", async ({
  page,
}) => {
  await boardOverflowing(page)
  await addProject(page, { name: "Q" })
  await page.locator("button[aria-expanded]", { hasText: "プロジェクト" }).click()
  await page.getByRole("checkbox", { name: "Q", exact: true }).check()
  await expect(page.locator("[data-board]")).toHaveCount(2)
  const board = page.locator("[data-board]").filter({ has: page.locator("[data-card]") })
  await boardEntered(board)
  const cards = board.locator("[data-lane]").first().locator("[data-card]")
  await cards.nth(1).scrollIntoViewIfNeeded()
  // カードとカードの間をまたいで囲む（丸ごと入るカードは無い）
  const above = (await cards.nth(1).boundingBox())!
  const at = { x: above.x + 30, y: above.y + above.height - 4 }
  await pickBird(page, at)
  await drag(page, at, { x: at.x + 40, y: at.y + 14 })
  await noteText(tellStand(page)).fill("この間のここ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("この間のここ")

  const list = await cards.nth(1).evaluateHandle(el => el.closest("[data-revealable]")!)
  const scrolled = await list.evaluate(el => el.scrollTop)
  const before = (await bubble.boundingBox())!.y
  await list.evaluate((el, top) => el.scrollTo(0, top), scrolled + 12)
  expect(await list.evaluate(el => el.scrollTop)).toBe(scrolled + 12)
  await expect.poll(async () => Math.round((await bubble.boundingBox())?.y ?? 0)).toBe(Math.round(before - 12))
})

test("ストーリーの地図の空いた所を囲んで付けた伝言は、倍率を枠より小さくなるまで下げても、囲んだ所のそばに付いて動く", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1700, height: 1000 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  await addProject(page)
  const board = page.locator("[data-board]")
  await showStoryMap(board)
  await boardEntered(board)
  const map = board.getByRole("application", { name: "ストーリーの地図" })
  const face = map.locator(":scope > div")
  const f = (await face.boundingBox())!
  const at = { x: f.x + 600, y: f.y + 400 }
  await pickBird(page, at)
  await drag(page, at, { x: at.x + 60, y: at.y + 30 })
  await noteText(tellStand(page)).fill("地図のここ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const frame = page.getByRole("button", { name: "伝言を開く" })
  await expect(frame).toContainText("地図のここ")
  const top = (await frame.boundingBox())!.y

  const out = board.getByRole("button", { name: "縮小" })
  while (await out.isEnabled()) await out.click()
  const small = (await face.boundingBox())!
  const seen = (await map.boundingBox())!
  expect(small.height).toBeLessThan(seen.height)
  // 囲んだ所の上の端は、面の上の端から 400px の所。面と同じ割合で縮む
  const rate = small.height / f.height
  const moved = small.y + 400 * rate - (f.y + 400)
  await expect.poll(async () => Math.abs((await frame.boundingBox())!.y - top - moved)).toBeLessThan(20)
})

test("ストーリーの地図の下の帯の空いた所も、地図の面がその後ろまで続いていても、囲んで伝言を付けられる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  await addProject(page)
  const board = page.locator("[data-board]")
  await showStoryMap(board)
  await boardEntered(board)
  const map = board.getByRole("application", { name: "ストーリーの地図" })
  const seen = (await map.boundingBox())!
  const face = (await map.locator(":scope > div").boundingBox())!
  const out = (await board.getByRole("button", { name: "縮小" }).boundingBox())!
  const at = { x: out.x - 80, y: out.y + 4 }
  expect(at.y).toBeGreaterThan(seen.y + seen.height)
  expect(face.y + face.height).toBeGreaterThan(at.y + 12)
  await pickBird(page, at)
  await drag(page, at, { x: at.x + 40, y: at.y + 12 })
  await noteText(tellStand(page)).fill("帯のここ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "伝言を開く" })).toContainText("帯のここ")
})
