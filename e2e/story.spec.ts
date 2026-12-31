// ストーリー: タスクボードは、はじめにプロジェクトボードを見せ、題の帯のバッジでストーリーの地図に移る。ストーリーカードをダブルクリックすると、そのストーリーのチケットだけのボードになり、
// チケットカードの番号にストーリーの番号が付く。題の帯の切り替えのバッジで、ストーリーの地図と全部のチケットのボード（プロジェクトボード）を替え、ストーリーのボードからストーリーの地図に戻る。
// 地図では、下の帯の［＋ ストーリー］で未登録のストーリーカードを置き、右の枠の名前を変えて離れると足し（何も変えずに外せば足さず、番号も進まない）、
// 様子（開始前・進行中・終了）と［終了させる］・［再開］を右の枠の上に出し、本文は Markdown として描いて鉛筆で原文を直す。カードを空いた目へドラッグすると 1 回だけ動き、
// 選んだカードの右の点から別のカードへ引くと矢印を足し、矢印を選んで Delete で外す。チケットスクリーンでチケットのストーリーを選べる
import type { Locator, Page } from "@playwright/test"
import { expect, joinedAiAuth, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { stillBox } from "./helpers/motion"
import { storedRecords } from "./helpers/stored"
import { addProject, boardEntered, showStoryMap } from "./helpers/taskboard"
import { CONTROL_CENTER_URL } from "./helpers/url"

type Project = { id: string; name: string; storyPrefix: string; lanes: { kind: string; id: string }[] }
type Story = {
  id: string
  name: string
  number: number
  pos: { x: number; y: number }
  links: string[]
  due?: string
  updatedAt: string
}
type Ticket = { id: string; name: string; story?: string }

const STORY = "@matomezu/taskboard:story"
const storyNamed = async (page: Page, name: string) =>
  (await storedRecords<Story>(page.request, STORY)).find(s => s.name === name)

// 掴んだ物の真ん中から (dx, dy) だけマウスで引いて離す
async function dragBy(page: Page, target: Locator, dx: number, dy: number) {
  await stillBox(target) // 開いた直後は面の置き場が動くことがある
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
  await addProject(page)
  const project = (await storedRecords<Project>(page.request, "@matomezu/taskboard:project"))[0]!
  const board = page.locator(`[data-board="${project.id}"]`)
  await showStoryMap(board)
  await boardEntered(board) // 入る間に測る・押すと、狭い窓のときの位置で決まる
  return { project, board }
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
  const back = board.getByRole("button", { name: "ストーリーマップ" })
  // ストーリーの地図では、チケットカードは出ない
  await expect(card).toBeVisible()
  await expect(inside).toHaveCount(0)

  // ダブルクリックで、そのストーリーのチケットだけ（番号に S01# が付く）。バッジのストーリーマップでストーリーの地図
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

  // ［＋ ストーリー］で置き、右の枠の名前を変えて離れると足す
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

test("チケットカードの右クリックで、見ていない物（プロジェクトボード・そのストーリーのボード・ストーリーマップ）に替わり、戻るで前に見ていた物に戻る", async ({
  page,
}) => {
  const { project, board } = await ready(page)
  const lane = project.lanes.find(l => l.kind === "lane")!.id
  await addStory(page, project.id, "右クリック")
  const story = (await storyNamed(page, "右クリック"))!
  for (const [name, args] of [
    ["右クリックの中", { story: story.id }],
    ["右クリックの外", {}],
  ] as const)
    expect(
      (
        await aiPerform(page, {
          action: "@matomezu/taskboard:ticket-add",
          args: { project: project.id, name, lane, ...args },
        })
      ).ok,
    ).toBe(true)

  await board.getByRole("button", { name: "プロジェクトボード" }).click()
  const inside = board.locator("[data-card]", { hasText: "右クリックの中" })
  const outside = board.locator("[data-card]", { hasText: "右クリックの外" })
  const menu = page.getByRole("menu")
  const rows = menu.getByRole("menuitem")
  const name = board.locator("[data-board-switch] [data-board-name]")
  const storyName = `${project.storyPrefix}${String(story.number).padStart(2, "0")} 右クリック`

  // ストーリーの無いチケットは、見ていない物のうちストーリーマップだけ
  await outside.click({ button: "right" })
  await expect(rows).toHaveText(["右プレスメニューSpace", "ストーリーマップの表示"])
  await page.keyboard.press("Escape")
  await expect(menu).toHaveCount(0)

  // ストーリーの中のチケットは、ストーリーのボードとストーリーマップ。押すとそのストーリーのボードへ（題の帯にストーリーの名前）
  await inside.click({ button: "right" })
  await expect(rows).toHaveText(["右プレスメニューSpace", "ストーリーのボード表示", "ストーリーマップの表示"])
  await rows.filter({ hasText: "ストーリーのボード表示" }).click()
  await expect(name).toHaveText(storyName)
  await expect(outside).toHaveCount(0)

  // ストーリーのボードでは、プロジェクトボードとストーリーマップ。押すとプロジェクトボードへ
  await inside.click({ button: "right" })
  await expect(rows).toHaveText(["右プレスメニューSpace", "プロジェクトボードの表示", "ストーリーマップの表示"])
  await rows.filter({ hasText: "プロジェクトボードの表示" }).click()
  await expect(name).toHaveText("プロジェクトボード")

  // 見せる物の替えは履歴に積むので、戻るでストーリーのボード。ストーリーマップの行でストーリーの地図へ
  await page.goBack()
  await expect(name).toHaveText(storyName)
  await inside.click({ button: "right" })
  await rows.filter({ hasText: "ストーリーマップの表示" }).click()
  await expect(name).toHaveText("ストーリーマップ")
  await expect(inside).toHaveCount(0)
})

test("題の帯: 歯車はプロジェクト名の隣、チケット追加は歯車の右（切り替えのバッジより高くならない）、切り替えのバッジは帯の中ほど。今見ている物は文字、移れる先はリンク", async ({
  page,
}) => {
  const { project, board } = await ready(page)
  await addStory(page, project.id, "決済")
  const story = (await storyNamed(page, "決済"))!
  const head = board.locator("h3").first()
  const add = board.getByRole("button", { name: "チケット追加" })
  const gear = board.getByRole("button", { name: "プロジェクト設定" })
  const badge = board.locator("[data-board-switch]")
  const current = badge.locator("[data-board-name]")
  const toProject = badge.getByRole("button", { name: "プロジェクトボード" })
  const toMap = badge.getByRole("button", { name: "ストーリーマップ" })
  const storyName = `${project.storyPrefix}${String(story.number).padStart(2, "0")} 決済`

  // ストーリーの地図: （リンクのプロジェクトボード｜ストーリーマップ）
  await expect(head).toHaveText(project.name)
  await expect(current).toHaveText("ストーリーマップ")
  await expect(toMap).toHaveCount(0)
  const [h, a, g, b, band] = await Promise.all([
    head.boundingBox(),
    add.boundingBox(),
    gear.boundingBox(),
    badge.boundingBox(),
    head.locator("xpath=../..").boundingBox(),
  ])
  expect(g!.x).toBeGreaterThan(h!.x + h!.width)
  expect(g!.x - (h!.x + h!.width)).toBeLessThan(20)
  expect(a!.x).toBeGreaterThan(g!.x + g!.width)
  expect(a!.x - (g!.x + g!.width)).toBeLessThan(20)
  expect(a!.height).toBeLessThanOrEqual(b!.height) // 帯を太らせない（帯の中でいちばん高いのは切り替えのバッジ）
  expect(Math.abs(b!.x + b!.width / 2 - (band!.x + band!.width / 2))).toBeLessThan(60)

  // プロジェクトボード: （プロジェクトボード｜リンクのストーリーマップ）
  await toProject.click()
  await expect(current).toHaveText("プロジェクトボード")
  await expect(toProject).toHaveCount(0)
  await toMap.click()
  await expect(current).toHaveText("ストーリーマップ")

  // ストーリーのボード: （リンクのプロジェクトボード｜ストーリーの名前｜リンクのストーリーマップ）
  await board.locator(`[data-story-card="${story.id}"]`).dblclick()
  await expect(current).toHaveText(storyName)
  await expect(badge.locator(":scope > *")).toHaveText(["プロジェクトボード", storyName, "ストーリーマップ"])
  await toProject.click()
  await expect(current).toHaveText("プロジェクトボード")
  await page.goBack()
  await expect(current).toHaveText(storyName)
  await toMap.click()
  await expect(current).toHaveText("ストーリーマップ")
})

test("右の枠: 期限はカレンダーで選んで右に日付を出し、境目をつかむと枠の幅が変わる", async ({ page }) => {
  const { project, board } = await ready(page)
  await addStory(page, project.id, "期限つき")
  const story = (await storyNamed(page, "期限つき"))!
  await board.locator(`[data-story-card="${story.id}"]`).click()
  const side = board.getByRole("complementary", { name: "ストーリー" })
  await expect(side.getByRole("button", { name: "期限を選ぶ" })).toBeVisible()
  await expect(side.locator("[data-due]")).toHaveCount(0)
  await side.locator('input[type="date"]').fill("2026-12-20", { force: true })
  await expect(side.locator("[data-due]")).toHaveText("2026-12-20")
  await expect.poll(async () => (await storyNamed(page, "期限つき"))?.due).toBe("2026-12-20")

  const before = (await side.boundingBox())!
  const handle = board.locator("[data-side-splitter]")
  const h = (await handle.boundingBox())!
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await page.mouse.down()
  await page.mouse.move(h.x + h.width / 2 - 60, h.y + h.height / 2, { steps: 4 })
  await page.mouse.up()
  expect((await side.boundingBox())!.width).toBeCloseTo(before.width + 60, -1)
})

test("右の枠: ストーリー名はそのままの文字の見出しで、鉛筆を押すと入力Form になり、Enter か離れると直して見出しに戻る。Esc では何もしない", async ({
  page,
}) => {
  const { project, board } = await ready(page)
  await addStory(page, project.id, "**名前**")
  const story = (await storyNamed(page, "**名前**"))!
  await board.locator(`[data-story-card="${story.id}"]`).click()
  const side = board.getByRole("complementary", { name: "ストーリー" })
  const nameOf = async () => (await storedRecords<Story>(page.request, STORY)).find(s => s.id === story.id)?.name
  await expect(side.getByRole("heading", { name: "**名前**" })).toBeVisible()
  await expect(side.getByRole("textbox", { name: "ストーリー名" })).toHaveCount(0)

  // Enter で直して見出しに戻る
  await side.getByRole("button", { name: "名前を編集" }).click()
  const input = side.getByLabel("ストーリー名")
  await expect(input).toBeFocused()
  await input.fill("ログイン")
  await input.press("Enter")
  await expect(side.getByRole("textbox", { name: "ストーリー名" })).toHaveCount(0)
  await expect(side.getByText("ログイン", { exact: true })).toBeVisible()
  await expect.poll(nameOf).toBe("ログイン")

  // Esc では何もしない（入力Form のまま）。離れると直す
  await side.getByRole("button", { name: "名前を編集" }).click()
  await input.fill("サインイン")
  await input.press("Escape")
  await expect(input).toBeFocused()
  await input.blur()
  await expect(side.getByText("サインイン", { exact: true })).toBeVisible()
  await expect.poll(nameOf).toBe("サインイン")
})

test("右の枠: 本文は小見出しの下に Markdown として描き、鉛筆を押すと原文の入力Form になり、離れると直してラベルに戻る", async ({
  page,
}) => {
  const { project, board } = await ready(page)
  await addStory(page, project.id, "本文つき")
  const story = (await storyNamed(page, "本文つき"))!
  await board.locator(`[data-story-card="${story.id}"]`).click()
  const side = board.getByRole("complementary", { name: "ストーリー" })
  await expect(side.getByText("（本文なし）")).toBeVisible()
  await side.getByRole("button", { name: "本文を編集" }).click()
  const area = side.locator("textarea")
  await expect(area).toBeFocused()
  await area.fill("## ねらい\n- **速く**出す")
  await area.blur()
  await expect(side.locator("textarea")).toHaveCount(0)
  await expect(side.getByRole("heading", { name: "ねらい" })).toBeVisible()
  await expect(side.locator("strong", { hasText: "速く" })).toBeVisible()
  await expect
    .poll(
      async () =>
        (await storedRecords<Story & { body: string }>(page.request, STORY)).find(s => s.id === story.id)?.body,
    )
    .toBe("## ねらい\n- **速く**出す")
})

test("右の枠: 本文を書いている間は、AI がそのストーリーを変えると断られ（being-edited）、離れると変えられる。書きかけて読み直すと、書いている途中の形で戻る", async ({
  page,
}) => {
  const { project, board } = await ready(page)
  await addStory(page, project.id, "書くストーリー")
  const story = (await storyNamed(page, "書くストーリー"))!
  const card = board.locator(`[data-story-card="${story.id}"]`)
  await card.click()
  const side = board.getByRole("complementary", { name: "ストーリー" })
  const ai = await joinedAiAuth()
  // 呼ぶたびに期限を替える（同じ値では何も変わらないので、ロックが届く前に一度通ると、そのあとは断られない）
  let day = 10
  const setDue = () =>
    aiPerform(
      page,
      { action: "@matomezu/taskboard:story-update", args: { due: `2027-01-${day++}` }, on: { record: story.id } },
      ai,
    )
  await side.getByRole("button", { name: "本文を編集" }).click()
  await expect.poll(async () => (await setDue()).reason).toBe("being-edited")
  const area = side.locator("textarea")
  await area.blur()
  await expect.poll(async () => (await setDue()).ok).toBe(true)

  await side.getByRole("button", { name: "本文を編集" }).click()
  await area.fill("書きかけ")
  await page.reload()
  await boardEntered(board)
  if (!(await side.isVisible())) await card.click()
  await expect(area).toHaveValue("書きかけ")
  await area.blur()
  await expect(side.getByText("書きかけ", { exact: true })).toBeVisible()
})

test("右の枠: 本文の見出しの右の［プロンプト］でダイアログを開いて書き、保存すると印が付く。？で働きを出す", async ({
  page,
}) => {
  const { project, board } = await ready(page)
  await addStory(page, project.id, "プロンプトつき")
  const story = (await storyNamed(page, "プロンプトつき"))!
  await board.locator(`[data-story-card="${story.id}"]`).click()
  const side = board.getByRole("complementary", { name: "ストーリー" })
  const button = side.getByRole("button", { name: "ストーリープロンプトを書く" })
  await expect(button.getByTitle("書いてある")).toHaveCount(0)
  await side.getByRole("button", { name: "ストーリープロンプト", exact: true }).click()
  const help = page.getByRole("note")
  await expect(help).toContainText("どんなチケットが属するのかを書いておくと")
  // 窓の右端の近くでも、吹き出しはふだんの幅（280px）で出て、窓に収まる
  const helpBox = (await help.boundingBox())!
  expect(helpBox.width).toBeCloseTo(280, 0)
  expect(helpBox.x + helpBox.width).toBeLessThanOrEqual(page.viewportSize()!.width)
  await page.keyboard.press("Escape")
  await button.click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("S")
  await dialog.getByRole("textbox", { name: "ストーリープロンプト" }).fill("バグはここへ")
  // 書きかけは、読み直したあとにダイアログを開き直すと戻る
  await page.reload() // ストーリーの地図を見たまま
  await board.locator(`[data-story-card="${story.id}"]`).click()
  await button.click()
  await expect(dialog.getByRole("textbox", { name: "ストーリープロンプト" })).toHaveValue("バグはここへ")
  await dialog.getByRole("button", { name: "保存" }).click()
  await expect(dialog).toHaveCount(0)
  await expect
    .poll(
      async () =>
        (await storedRecords<Story & { prompt: string }>(page.request, STORY)).find(s => s.id === story.id)?.prompt,
    )
    .toBe("バグはここへ")
  await expect(button.getByTitle("書いてある")).toHaveCount(1)
})

test("ストーリーの地図の下の帯の［全体を見せる］で、全部のストーリーカードが窓に収まる。プロジェクトボードへのボタンは無い", async ({
  page,
}) => {
  const { project, board } = await ready(page)
  for (const name of ["左上", "右下"]) await addStory(page, project.id, name)
  const far = (await storyNamed(page, "右下"))!
  expect(
    (
      await aiPerform(page, {
        action: "@matomezu/taskboard:story-update",
        args: { pos: { x: 4, y: 3 } },
        on: { record: far.id },
      })
    ).ok,
  ).toBe(true)
  const map = board.locator(`[data-story-map="${project.id}"]`)
  await expect(map.getByRole("button", { name: "プロジェクトボード" })).toHaveCount(0)
  const viewport = map.getByRole("application", { name: "ストーリーの地図" })
  // 右下を動かしたのが画面に届いてから押す（届く前に押すと、動かす前の目で合わせる）。倍率 100% のカードの左上どうしの差は、
  // 目の差に目の大きさ（180 × 100）を掛けた物
  const card = (name: string) => board.locator("[data-story-card]", { hasText: name })
  const near = (await storyNamed(page, "左上"))!.pos
  await expect
    .poll(async () => {
      const [a, b] = [await card("左上").boundingBox(), await card("右下").boundingBox()]
      return a && b ? [b.x - a.x, b.y - a.y] : null
    })
    .toEqual([(4 - near.x) * 180, (3 - near.y) * 100])
  await map.getByRole("button", { name: "全体を見せる" }).click()
  const v = (await viewport.boundingBox())!
  for (const name of ["左上", "右下"]) {
    const c = (await card(name).boundingBox())!
    expect(c.x).toBeGreaterThanOrEqual(v.x - 1)
    expect(c.y).toBeGreaterThanOrEqual(v.y - 1)
    expect(c.x + c.width).toBeLessThanOrEqual(v.x + v.width + 1)
    expect(c.y + c.height).toBeLessThanOrEqual(v.y + v.height + 1)
  }
})

test("ストーリーの地図: Ctrl（Mac は Cmd）+ホイールでポインタの下を動かさずに倍率が変わり、空いた所のドラッグで面がずれ、空いた所を押すだけなら選びが外れる", async ({
  page,
}) => {
  const { project, board } = await ready(page)
  await addStory(page, project.id, "面A")
  const a = (await storyNamed(page, "面A"))!
  const cardA = board.locator(`[data-story-card="${a.id}"]`)
  await expect(cardA).toBeVisible()
  const map = board.locator(`[data-story-map="${project.id}"]`)
  const viewport = map.getByRole("application", { name: "ストーリーの地図" })
  const pct = map.locator('[aria-live="polite"]')
  await expect(pct).toHaveText("100%")

  // カードの真ん中で、Cmd（Meta）を押しながらホイールを上へ回すと、回した量に合わせて大きくなり、ポインタの下のカードの点は動かない
  await stillBox(viewport)
  const v = (await viewport.boundingBox())!
  const empty = { x: v.x + v.width - 40, y: v.y + v.height - 40 }
  const c0 = (await cardA.boundingBox())!
  const at = { x: c0.x + c0.width / 2, y: c0.y + c0.height / 2 }
  await page.mouse.move(at.x, at.y)
  await page.keyboard.down("Meta")
  await page.mouse.wheel(0, -100)
  await page.keyboard.up("Meta")
  await expect(pct).toHaveText("116%")
  await stillBox(cardA)
  const c1 = (await cardA.boundingBox())!
  expect(Math.abs(c1.x + c1.width / 2 - at.x)).toBeLessThan(2)
  expect(Math.abs(c1.y + c1.height / 2 - at.y)).toBeLessThan(2)

  // 空いた所を押して引くと、引いた分だけ面がずれる（窓のスクロールが逆に進む）
  const scroll = () => viewport.evaluate(el => ({ left: el.scrollLeft, top: el.scrollTop }))
  const before = await scroll()
  await page.mouse.move(empty.x, empty.y)
  await page.mouse.down()
  await page.mouse.move(empty.x - 30, empty.y - 20, { steps: 4 })
  await page.mouse.move(empty.x - 60, empty.y - 40, { steps: 4 })
  await page.mouse.up()
  await expect.poll(scroll).toEqual({ left: before.left + 60, top: before.top + 40 })

  // カードを選び、空いた所を押すだけ（動かさずに離す）なら選びが外れる。選ぶと右の枠が開いて窓が狭まるので、空いた所は測り直す
  await cardA.click()
  await expect(cardA).toHaveAttribute("data-selected", "true")
  await stillBox(viewport)
  const narrowed = (await viewport.boundingBox())!
  await page.mouse.click(narrowed.x + narrowed.width - 40, narrowed.y + narrowed.height - 40)
  await expect(cardA).toHaveAttribute("data-selected", "false")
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

  // A を選び、右の点から B へ引くと矢印
  await cardA.click()
  await dragTo(page, cardA.getByRole("button", { name: "矢印を引く" }), cardB)
  await expect.poll(async () => (await storyNamed(page, "地図A"))?.links).toEqual([b.id])
  // 画面の書き込みは順に届くので、矢印が届いた後なら、使っている目へのドラッグが書いていないと分かる
  expect((await storyNamed(page, "地図B"))!.updatedAt).toBe(moved)

  // 矢印を選んで Delete で外す
  const arrow = board.locator(`[data-story-arrow="${a.id}>${b.id}"]`)
  await arrow.locator("polyline").last().click({ force: true })
  await expect(arrow).toHaveAttribute("data-selected", "true")
  await page.keyboard.press("Delete")
  await expect.poll(async () => (await storyNamed(page, "地図A"))?.links).toEqual([])
})

test("［＋ ストーリー］は名前を変えて離れるまで足さず、何も変えずに外せば番号は進まない。全部完了で［終了させる］、閉じたら［再開］", async ({
  page,
}) => {
  const { project, board } = await ready(page)
  const lanes = project.lanes.filter(l => l.kind === "lane")
  await addStory(page, project.id, "既存")
  const before = await storedRecords<Story>(page.request, STORY)
  const last = Math.max(...before.filter(s => s.name === "既存").map(s => s.number))
  const plus = board.getByRole("button", { name: "ストーリー", exact: true })
  const unregistered = board.locator("[data-unregistered-card]")

  // 置いただけでは足さない。ほかのカードを選ぶと消え、ごみ箱でも消える
  await plus.click()
  await expect(unregistered).toBeVisible()
  // 未登録のストーリーカードには、プロンプトのボタンを出さない
  await expect(board.getByRole("button", { name: "ストーリープロンプトを書く" })).toHaveCount(0)
  await board.locator(`[data-story-card="${(await storyNamed(page, "既存"))!.id}"]`).click()
  await expect(unregistered).toHaveCount(0)
  await plus.click()
  await board.getByRole("button", { name: "消す" }).click()
  await expect(unregistered).toHaveCount(0)
  expect((await storedRecords<Story>(page.request, STORY)).length).toBe(before.length)

  // 名前を変えて Enter で、次の番号で 1 つだけ足す
  await plus.click()
  const name = board.getByLabel("ストーリー名")
  await expect(name).toBeFocused()
  await name.fill("新規")
  await name.press("Enter")
  await expect.poll(async () => (await storyNamed(page, "新規"))?.number).toBe(last + 1)
  expect((await storedRecords<Story>(page.request, STORY)).length).toBe(before.length + 1)
  const made = (await storyNamed(page, "新規"))!
  const card = board.locator(`[data-story-card="${made.id}"]`)
  const side = board.getByRole("complementary", { name: "ストーリー" })
  await expect(side.getByText("開始前")).toBeVisible()

  // 作業中のレーンのチケットで進行中、完了させると［終了させる］、閉じると終了と［再開］
  const added = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: project.id, name: "様子", lane: lanes[1]!.id, story: made.id },
  })
  expect(added.ok).toBe(true)
  await expect(card).toHaveAttribute("data-state", "in-progress")
  await expect(side.getByText("進行中")).toBeVisible()
  await expect(side.getByRole("button", { name: "終了させる" })).toHaveCount(0)
  // 進捗: レーンごとの行と、進行中のカードの下の縁の棒
  await expect(side.locator(`[data-lane-count="${lanes[1]!.id}"]`)).toContainText("1")
  await expect(side.getByText("完了 0 / 1")).toBeVisible()
  await expect(card.locator('[data-role="working"]')).toHaveCount(1)
  expect(
    (
      await aiPerform(page, {
        action: "@matomezu/taskboard:ticket-complete",
        args: {},
        on: { record: added.result.ticket },
      })
    ).ok,
  ).toBe(true)
  await side.getByRole("button", { name: "終了させる" }).click()
  await expect(card).toHaveAttribute("data-state", "closed")
  await expect(side.getByText("終了", { exact: true })).toBeVisible()
  await side.getByRole("button", { name: "再開" }).click()
  await expect(card).toHaveAttribute("data-state", "in-progress")
})

test("完了したチケットのあるストーリーを消すと、消えるまでの間は［消す］が押せない", async ({ page }) => {
  const { project, board } = await ready(page)
  await addStory(page, project.id, "済んだ話")
  const story = (await storyNamed(page, "済んだ話"))!
  const added = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: project.id, name: "済んだ事", lane: "unsorted", body: "窓に来ていない本文", story: story.id },
  })
  const on = { record: added.result.ticket }
  expect((await aiPerform(page, { action: "@matomezu/taskboard:ticket-complete", args: {}, on })).ok).toBe(true)
  await page.reload() // 完了したチケットの本文を、窓が持っていない形にする（ストーリーの地図は開いたまま）
  await boardEntered(board)

  const send = Promise.withResolvers<void>()
  await page.route("**/api/perform", async route => {
    await send.promise
    await route.continue()
  })
  const card = board.locator(`[data-story-card="${story.id}"]`)
  await card.click()
  const remove = board.getByRole("button", { name: "消す" })
  await remove.click()
  await expect(remove).toBeDisabled()
  await expect(card).toBeVisible()
  send.resolve()
  await expect(card).toHaveCount(0)
  await expect(remove).toHaveCount(0)
})
