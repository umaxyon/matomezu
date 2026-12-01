// ストーリー: タスクボードは、はじめにストーリーの地図を見せる。ストーリーカードをダブルクリックすると、そのストーリーのチケットだけのボードになり、
// チケットカードの番号にストーリーの番号が付く。題の帯の［↑］で地図に戻り、地図の下の帯の［プロジェクトボード］で全部のチケットのボードになる。
// 地図では、下の帯の［＋ ストーリー］で足し、右の枠の名前を離れると直り、カードを空いた目へドラッグすると 1 回だけ動き、
// 選んだカードの右の点から別のカードへ引くと矢印を足し、矢印を選んで Delete で外す。チケットスクリーンでチケットのストーリーを選べる
import type { Locator, Page } from "@playwright/test"
import { CONTROL_CENTER_URL, expect, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { storedRecords } from "./helpers/stored"

type Project = { id: string; name: string; storyPrefix: string; lanes: { kind: string; id: string }[] }
type Story = { id: string; name: string; pos: { x: number; y: number }; links: string[]; updatedAt: string }
type Ticket = { id: string; name: string; story?: string }

const STORY = "@matomezu/taskboard:story"
const storyNamed = async (page: Page, name: string) =>
  (await storedRecords<Story>(page.request, STORY)).find(s => s.name === name)

// 掴んだ物の真ん中から (dx, dy) だけマウスで引いて離す
async function dragBy(page: Page, target: Locator, dx: number, dy: number) {
  const box = (await target.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 })
  await page.mouse.move(x + dx, y + dy, { steps: 4 })
  await page.mouse.up()
}
async function dragTo(page: Page, from: Locator, to: Locator) {
  const a = (await from.boundingBox())!
  const b = (await to.boundingBox())!
  await dragBy(page, from, b.x + b.width / 2 - (a.x + a.width / 2), b.y + b.height / 2 - (a.y + a.height / 2))
}

async function ready(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  if ((await storedRecords<Project>(page.request, "@matomezu/taskboard:project")).length === 0)
    expect((await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: {} })).ok).toBe(true)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  return { project, board: page.locator(`[data-board="${project.id}"]`) }
}
const addStory = async (page: Page, project: string, name: string) =>
  expect((await aiPerform(page, { action: "@matomezu/taskboard:story-add", args: { project, name } })).ok).toBe(true)

test("ストーリーの地図から、ストーリーのボードとプロジェクトボードに入って戻り、チケットスクリーンでストーリーを選べる", async ({
  page,
}) => {
  const { project, board } = await ready(page)
  const lane = project.lanes.find(l => l.kind === "lane")!.id
  await addStory(page, project.id, "ログイン")
  const story = (await storyNamed(page, "ログイン"))!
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

  const card = board.locator(`[data-story-card="${story.id}"]`)
  const inside = board.locator("[data-card]", { hasText: "ストーリーの中" })
  const outside = board.locator("[data-card]", { hasText: "ストーリーの外" })
  const back = board.getByRole("button", { name: "ストーリーの地図に戻る" })
  // はじめはストーリーの地図（チケットカードは出ない）
  await expect(card).toBeVisible()
  await expect(inside).toHaveCount(0)

  // ダブルクリックで、そのストーリーのチケットだけ（番号に S01# が付く）。［↑］で地図
  await card.dblclick()
  await expect(inside).toContainText(`${project.storyPrefix}01#`)
  await expect(outside).toHaveCount(0)
  await back.click()
  await expect(card).toBeVisible()

  // プロジェクトボードは全部のチケット
  await board.getByRole("button", { name: "プロジェクトボード" }).click()
  await expect(inside).toBeVisible()
  await expect(outside).toBeVisible()
  await expect(outside).not.toContainText("#")
  await back.click()

  // ［＋ ストーリー］で足し、右の枠の名前を離れると直る
  await board.getByRole("button", { name: "ストーリー", exact: true }).click()
  const name = board.getByLabel("ストーリー名")
  await expect(name).toBeFocused()
  await name.fill("検索")
  await name.blur()
  await expect.poll(async () => (await storyNamed(page, "検索")) !== undefined).toBe(true)

  // チケットスクリーンで、ストーリーの外のチケットを「検索」に入れる
  await board.getByRole("button", { name: "プロジェクトボード" }).click()
  await outside.click()
  const picker = page.getByRole("combobox", { name: "ストーリー", exact: true })
  await picker.selectOption({ label: `${project.storyPrefix}02 検索` })
  await expect
    .poll(async () => {
      const tickets = await storedRecords<Ticket>(page.request, "@matomezu/taskboard:ticket")
      return tickets.find(t => t.name === "ストーリーの外")?.story === (await storyNamed(page, "検索"))?.id
    })
    .toBe(true)
})

test("ストーリーカードを空いた目へドラッグすると 1 回だけ動き、矢印を引いて Delete で外す", async ({ page }) => {
  const { project, board } = await ready(page)
  for (const name of ["地図A", "地図B"]) await addStory(page, project.id, name)
  const a = (await storyNamed(page, "地図A"))!
  const b = (await storyNamed(page, "地図B"))!
  const cardA = board.locator(`[data-story-card="${a.id}"]`)
  const cardB = board.locator(`[data-story-card="${b.id}"]`)
  await expect(cardB).toBeVisible()

  // B を 1 行下の目へ（離したときに 1 回だけ直す。目の高さは 100px、倍率は 100%）
  await dragBy(page, cardB, 0, 100)
  await expect.poll(async () => (await storyNamed(page, "地図B"))?.pos).toEqual({ x: b.pos.x, y: b.pos.y + 1 })
  const moved = (await storyNamed(page, "地図B"))!.updatedAt
  // 使っている目（A の目）へは動かない
  await dragTo(page, cardB, cardA)
  await expect(cardB).toBeVisible()
  expect((await storyNamed(page, "地図B"))!.updatedAt).toBe(moved)

  // A を選び、右の点から B へ引くと矢印
  await cardA.click()
  await dragTo(page, cardA.getByRole("button", { name: "矢印を引く" }), cardB)
  await expect.poll(async () => (await storyNamed(page, "地図A"))?.links).toEqual([b.id])

  // 矢印を選んで Delete で外す
  const arrow = board.locator(`[data-story-arrow="${a.id}>${b.id}"]`)
  await arrow.locator("line").last().click({ force: true })
  await expect(arrow).toHaveAttribute("data-selected", "true")
  await page.keyboard.press("Delete")
  await expect.poll(async () => (await storyNamed(page, "地図A"))?.links).toEqual([])
})
