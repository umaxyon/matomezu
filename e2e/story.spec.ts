// ストーリー: タスクボードの題の帯でストーリーを選ぶとそのチケットだけのボードになり、チケットカードの番号にストーリーの番号が付く。
// 鉛筆のダイアログでストーリーを足し、チケットスクリーンでチケットのストーリーを選べる
import { CONTROL_CENTER_URL, expect, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { storedRecords } from "./helpers/stored"

type Project = { id: string; name: string; storyPrefix: string; lanes: { kind: string; id: string }[] }
type Story = { id: string; name: string }
type Ticket = { id: string; name: string; story?: string }

test("ストーリーを選ぶとそのチケットだけが並び、ダイアログで足し、チケットスクリーンで選べる", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<Project>(page.request, "@matomezu/taskboard:project")).length === 0)
    expect((await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: {} })).ok).toBe(true)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  const lane = project.lanes.find(l => l.kind === "lane")!.id
  const added = await aiPerform(page, {
    action: "@matomezu/taskboard:story-add",
    args: { project: project.id, name: "ログイン" },
  })
  expect(added.ok).toBe(true)
  const story = (await storedRecords<Story>(page.request, "@matomezu/taskboard:story")).find(
    s => s.name === "ログイン",
  )!
  for (const [name, args] of [
    ["ストーリーの中", { story: story.id }],
    ["ストーリーの外", {}],
  ] as const)
    expect(
      (
        await aiPerform(page, {
          action: "@matomezu/taskboard:ticket-add",
          args: { project: project.id, name, lane, ...args },
        })
      ).ok,
    ).toBe(true)

  const board = page.locator(`[data-board="${project.id}"]`)
  const inside = board.locator("[data-card]", { hasText: "ストーリーの中" })
  const outside = board.locator("[data-card]", { hasText: "ストーリーの外" })
  // プロジェクト全体のボード: 両方が並び、ストーリーのチケットの番号には S01# が付く
  await expect(inside).toContainText(`${project.storyPrefix}01#`)
  await expect(outside).toBeVisible()
  await expect(outside).not.toContainText("#")

  // ストーリーを選ぶと、そのチケットだけになる。プロジェクト全体に戻せる
  const chooser = board.getByRole("combobox", { name: "出すストーリー" })
  await chooser.selectOption(story.id)
  await expect(inside).toBeVisible()
  await expect(outside).toHaveCount(0)
  await chooser.selectOption({ label: "プロジェクト全体" })
  await expect(outside).toBeVisible()

  // 鉛筆のダイアログでストーリーを足すと、選びに並ぶ
  await board.getByRole("button", { name: "ストーリーを編集" }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByRole("button", { name: "ストーリー追加" }).click()
  await dialog.getByLabel("ストーリー名").fill("検索")
  await dialog.getByRole("button", { name: "追加", exact: true }).click()
  await expect(dialog.getByRole("button", { name: /02\s*検索/ })).toBeVisible()
  await dialog.getByRole("button", { name: "閉じる" }).click()
  await expect(chooser.locator("option", { hasText: "検索" })).toHaveCount(1)

  // チケットスクリーンで、ストーリーの外のチケットを「検索」に入れる
  await outside.click()
  const picker = page.getByRole("combobox", { name: "ストーリー", exact: true })
  await picker.selectOption({ label: `${project.storyPrefix}02 検索` })
  await expect
    .poll(async () => {
      const tickets = await storedRecords<Ticket>(page.request, "@matomezu/taskboard:ticket")
      const searchStory = (await storedRecords<Story>(page.request, "@matomezu/taskboard:story")).find(
        s => s.name === "検索",
      )
      return tickets.find(t => t.name === "ストーリーの外")?.story === searchStory?.id
    })
    .toBe(true)
})
