// 伝言のスタンドのタブとワンタッチ操作（チケット）: 管理者がいれば管理者経由で開き、ボタンで管理者へ伝言を付ける。
// 個別指示では空室も送り先に並び（伝言は送れない）、担当にする・レーンを移す・担当から外す（作業中のレーンの最後の 1 人なら、移すレーンかこのままかを選ぶ）。
// 書きかけは操作と一緒に選んだ送り先へ伝え、空室なら残す。覚えた送り先が空室なら、開いたときは空室でない先頭を選ぶ
import { expect, joinedAiAuth, type Page, test } from "./fixtures"
import { aiPerform, userPerform } from "./helpers/ai"
import { chooseRecipient, directTab, noteStand, noteText, pasteNoteImage, tellStand } from "./helpers/note"
import { storedRecords } from "./helpers/stored"
import { addProject, boardEntered } from "./helpers/taskboard"
import { picker, pickTool } from "./helpers/tool-picker"
import { CONTROL_CENTER_URL } from "./helpers/url"

type Room = { id: string; name: string }
type Project = {
  id: string
  workingLane?: string
  doneLane?: string
  lanes: { kind: string; id: string; name: string }[]
}
type Ticket = { id: string; name: string; lane: string; assignees: string[] }

const NAME = "ワンタッチのチケット"

// e2e のワークルームを管理者にし、プロジェクトとチケット 1 枚（作業中でないレーン）を足して、プロジェクトボードで鳥ツールにしてチケットカードを押す
async function openOnTicket(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await joinedAiAuth()
  const rooms = await storedRecords<Room>(page.request, "@matomezu/base:workroom")
  expect(
    await userPerform(page, "@matomezu/base:admin-set", { workroom: rooms.find(r => r.name === "e2e")!.id }),
  ).toMatchObject({ ok: true })
  await addProject(page)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  const lane = project.lanes.find(
    l => l.kind === "lane" && l.id !== project.workingLane && l.id !== project.doneLane,
  )!.id
  expect(
    (
      await aiPerform(page, {
        action: "@matomezu/taskboard:ticket-add",
        args: { project: project.id, name: NAME, lane },
      })
    ).ok,
  ).toBe(true)
  const board = page.locator(`[data-board="${project.id}"]`)
  const card = board.locator("[data-card]", { hasText: NAME })
  await expect(card).toBeVisible()
  const box = await boardEntered(board)
  await page.mouse.move(box.x + box.width - 20, box.y + box.height - 20)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await pickTool(page, "鳥ツール")
  await card.click()
  await expect(tellStand(page)).toBeVisible()
  const reopen = async () => {
    await expect(tellStand(page)).toHaveCount(0)
    await board.locator("[data-card]", { hasText: NAME }).click()
    await expect(tellStand(page)).toBeVisible()
    await directTab(page)
  }
  return { project, reopen }
}

const ticketNow = async (page: Page) =>
  (await storedRecords<Ticket>(page.request, "@matomezu/taskboard:ticket")).find(t => t.name === NAME)!

test("管理者がいれば、スタンドは管理者経由で開き、宛先は管理者。［振ってください］で、その文の伝言が管理者へ付く", async ({
  page,
}) => {
  await openOnTicket(page)
  const stand = tellStand(page)
  await expect(stand.getByRole("tab", { name: "管理者経由" })).toHaveAttribute("aria-selected", "true")
  await expect(stand).toContainText(/宛先:\s*e2e（管理者）/)
  await expect(stand.getByRole("group", { name: "送り先", exact: true })).toHaveCount(0)
  // 担当がいないので、外す伝言のボタンは無い
  await expect(stand.getByRole("button", { name: "担当を外してください" })).toHaveCount(0)
  await stand.getByRole("button", { name: "振ってください" }).click()
  await expect(stand).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toContainText("振ってください")
  await expect(bubble.getByTitle("e2eへの伝言")).toBeVisible()
})

test("管理者経由で文言を含めて上限を超えると書きかけが残り、短くすると文言・本文・画像が一緒に届く", {
  tag: "@chromium",
}, async ({ page }) => {
  await openOnTicket(page)
  const stand = tellStand(page)
  const text = noteText(stand)
  const label = "振ってください"
  const assign = stand.getByRole("button", { name: label })
  const limit = "あ".repeat(2000 - label.length - 1)
  await text.fill(`${limit}い`)
  await pasteNoteImage(stand)
  await expect(assign).toBeDisabled()
  await expect(text).toHaveValue(`${limit}い`)
  await expect(stand.getByText(`${label}：伝言が長すぎます`)).toBeVisible()
  await text.fill(limit)
  await expect(assign).toBeEnabled()
  await expect(stand.getByRole("button", { name: "レーンを移してください" })).toBeDisabled()
  const body = "この画面を見てください\n右上のボタンです"
  await text.fill(body)
  await assign.click()
  await expect(stand).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toHaveCount(1)
  await expect(bubble.getByTitle("e2eへの伝言")).toBeVisible()
  await bubble.click()
  await expect(noteText(noteStand(page))).toHaveValue(`${label}\n${body}`)
  await expect(noteStand(page).getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
})

test("管理者経由で画像だけを貼ると、ボタンの文言に画像が添わる", { tag: "@chromium" }, async ({ page }) => {
  await openOnTicket(page)
  const stand = tellStand(page)
  await pasteNoteImage(stand)
  await stand.getByRole("button", { name: "閉じてください" }).click()
  await expect(stand).toHaveCount(0)
  await expect(page.getByRole("button", { name: "伝言を開く" })).toHaveText("閉じてください🖼 1")
})

test("個別指示で担当にすると、選んだ送り先へ本文と画像も一緒に届く", { tag: "@chromium" }, async ({ page }) => {
  await openOnTicket(page)
  await chooseRecipient(page, "e2e")
  const stand = tellStand(page)
  const long = "あ".repeat(2000)
  await noteText(stand).fill(long)
  await pasteNoteImage(stand)
  await expect(stand.getByRole("button", { name: "担当にする" })).toBeDisabled()
  await expect(noteText(stand)).toHaveValue(long)
  await noteText(stand).fill("この画像を確認してください")
  await stand.getByRole("button", { name: "担当にする" }).click()
  await expect.poll(async () => (await ticketNow(page)).assignees).toHaveLength(1)
  await expect(stand).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble.getByTitle("e2eへの伝言")).toBeVisible()
  await bubble.click()
  await expect(noteText(noteStand(page))).toHaveValue("担当にする\nこの画像を確認してください")
  await expect(noteStand(page).getByRole("list", { name: "画像" }).getByRole("listitem")).toHaveCount(1)
})

test("個別指示で空室を担当にしたら書きかけを残し、送り先を選び直してレーンを移すときに伝える", async ({ page }) => {
  const { project } = await openOnTicket(page)
  expect(
    await userPerform(page, "@matomezu/base:workroom-add", {
      name: "空き部屋",
      bird: "@matomezu/base:bird-kind-suzume",
    }),
  ).toMatchObject({ ok: true })
  await chooseRecipient(page, "空き部屋")
  const stand = tellStand(page)
  await noteText(stand).fill("確認をお願いします")
  await stand.getByRole("button", { name: "担当にする" }).click()
  await expect.poll(async () => (await ticketNow(page)).assignees).toHaveLength(1)
  await expect(noteText(stand)).toHaveValue("確認をお願いします")
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toHaveCount(0)
  await chooseRecipient(page, "e2e")
  const todo = project.lanes.find(l => l.kind === "lane" && l.id !== project.workingLane && l.id !== project.doneLane)!
  await stand.getByRole("button", { name: /レーンを移す/ }).click()
  await expect(bubble).toHaveCount(0)
  await stand.getByRole("group", { name: "レーンを移す", exact: true }).getByRole("button", { name: todo.name }).click()
  await expect.poll(async () => (await ticketNow(page)).lane).toBe(todo.id)
  await expect(stand).toHaveCount(0)
  await expect(bubble.getByTitle("e2eへの伝言")).toBeVisible()
  await bubble.click()
  await expect(noteText(noteStand(page))).toHaveValue("レーンを移す\n確認をお願いします")
})

test("個別指示では空室も送り先に並び、伝言は送れない。担当にする・最後の担当をこのままのレーンで外す・レーンを移す", async ({
  page,
}) => {
  const { project, reopen } = await openOnTicket(page)
  const room = await userPerform<{ workroom: string }>(page, "@matomezu/base:workroom-add", {
    name: "空き部屋",
    bird: "@matomezu/base:bird-kind-suzume",
  })
  expect(room).toMatchObject({ ok: true })
  const stand = tellStand(page)
  await directTab(page)
  await chooseRecipient(page, "空き部屋")
  await expect(stand.getByRole("status")).toHaveText(/空室です\s*伝言は送れません/)
  await noteText(stand).fill("書いても")
  await expect(stand.getByRole("button", { name: "伝言", exact: true })).toBeDisabled()
  await expect(stand.getByRole("button", { name: "示す", exact: true })).toBeDisabled()
  await noteText(stand).fill("")
  // 担当にする: 担当に入り（作業中のレーンへ移り）、スタンドは閉じる。開き直すと、覚えた空室でなく空室でない先頭が選ばれ、
  // 空室の行に（担当）が添わり、選べばボタンは「担当から外す」に替わる
  const working = project.lanes.find(l => l.id === project.workingLane)!
  const todo = project.lanes.find(l => l.kind === "lane" && l.id !== project.workingLane && l.id !== project.doneLane)!
  await stand.getByRole("button", { name: "担当にする" }).click()
  await expect.poll(async () => (await ticketNow(page)).assignees).toHaveLength(1)
  expect((await ticketNow(page)).lane).toBe(working.id)
  await reopen()
  const recipients = stand.getByRole("group", { name: "送り先", exact: true })
  await expect(recipients.getByRole("radio", { checked: true })).toHaveAccessibleName(/^e2e/)
  await expect(recipients).toContainText("空き部屋（担当）（空室）")
  await chooseRecipient(page, "空き部屋")
  // 作業中のレーンで最後の 1 人を外すときは、移すレーンかこのままかを選ぶ
  await stand.getByRole("button", { name: /担当から外す/ }).click()
  await stand.getByRole("group", { name: "移すレーン", exact: true }).getByRole("button", { name: "このまま" }).click()
  await expect.poll(async () => (await ticketNow(page)).assignees).toHaveLength(0)
  expect((await ticketNow(page)).lane).toBe(working.id)
  await reopen()
  await chooseRecipient(page, "空き部屋")
  await expect(stand.getByRole("button", { name: "担当にする" })).toBeVisible()
  // レーンを移す: 送り先と関係なく、今のレーンと完了のレーンのほかから選ぶ
  await stand.getByRole("button", { name: /レーンを移す/ }).click()
  await stand.getByRole("group", { name: "レーンを移す", exact: true }).getByRole("button", { name: todo.name }).click()
  await expect.poll(async () => (await ticketNow(page)).lane).toBe(todo.id)
})

test("完了のチケットのレーンを個別指示で移すと、常駐と切れている間は完了のレーンに残り、つながると本文を保ったまま移る", async ({
  page,
}) => {
  const { project, reopen } = await openOnTicket(page)
  const { id } = await ticketNow(page)
  const on = { record: id }
  const body = "閉じる前に書いた本文"
  expect(await userPerform(page, "@matomezu/taskboard:ticket-update", { body }, on)).toMatchObject({ ok: true })
  expect(await userPerform(page, "@matomezu/taskboard:ticket-complete", {}, on)).toMatchObject({ ok: true })
  await page.keyboard.press("Escape")
  const todo = project.lanes.find(l => l.kind === "lane" && l.id !== project.workingLane && l.id !== project.doneLane)!
  const inLane = (lane: string) => page.locator(`[data-lane="${lane}"]`).locator("[data-card]", { hasText: NAME })
  await expect(inLane(project.doneLane!)).toBeVisible()
  await reopen()

  let refused = 0
  await page.route("**/api/perform", async route => {
    refused += 1
    await route.abort()
  })
  const stand = tellStand(page)
  await stand.getByRole("button", { name: /レーンを移す/ }).click()
  await stand.getByRole("group", { name: "レーンを移す", exact: true }).getByRole("button", { name: todo.name }).click()
  await expect.poll(() => refused).toBeGreaterThan(0)
  await expect(inLane(project.doneLane!)).toBeVisible()
  await page.unroute("**/api/perform")
  await expect(inLane(todo.id)).toBeVisible()
  expect(await ticketNow(page)).toMatchObject({ lane: todo.id, body })
})
