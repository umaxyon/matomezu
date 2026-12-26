// タスクボード: コントロールセンターの左の一覧でプロジェクトのタスクボードを出す・隠す、レーンにチケットのチケットカードが並ぶ、レーンの最大化と並べ方の一覧
import { expect, joinedAiAuth, test } from "./fixtures"
import { aiPerform, fullIds, userPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { noteText, tellStand } from "./helpers/note"
import { storedRecords } from "./helpers/stored"
import { addProject, boardEntered } from "./helpers/taskboard"
import { picker, pickTool } from "./helpers/tool-picker"
import { CONTROL_CENTER_URL } from "./helpers/url"

type Row = {
  id: string
  name: string
  lanes?: { kind: string; id: string }[]
  createdBy?: { workroom?: { id: string } }
}

test("一覧でタスクボードを出し入れし、レーンにチケットカードが並び、最大化と並べ方の一覧が動く", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  // e2e の用意はレコードを空にするので、プロジェクトを足す
  await addProject(page)
  const first = (await storedRecords<Row>(page.request, "@matomezu/taskboard:project"))[0]!
  const lane = first.lanes!.find(l => l.kind === "lane")!.id
  expect(
    (
      await aiPerform(page, {
        action: "@matomezu/taskboard:ticket-add",
        args: { project: first.id, name: "最初のチケットカード", lane },
      })
    ).ok,
  ).toBe(true)
  expect(
    (
      await aiPerform(page, {
        action: "@matomezu/taskboard:ticket-add",
        args: { project: first.id, name: "二枚目", lane, priority: "high" },
      })
    ).ok,
  ).toBe(true)

  // 何も選んでいなければ、最初のプロジェクトだけが出る
  const board = page.locator(`[data-board="${first.id}"]`)
  await expect(board).toBeVisible()
  // はじめに見せるのはプロジェクトボード
  await expect(board.locator("[data-board-switch] [aria-current]")).toHaveText("プロジェクトボード")
  const card = board.locator("[data-card]", { hasText: "最初のチケットカード" })
  await expect(card).toContainText("-0001")
  // レーンのタイトル帯は、名前の右に「/ 数」でチケットカードの数を出す
  const laneCards = board.locator(`[data-lane="${lane}"]`)
  const count = await laneCards.locator("[data-card]").count()
  await expect(laneCards.locator("[data-lane-count]")).toHaveText(` / ${count}`)

  // 一覧は最初は閉じていて、見出しで開く。チェックを外すとタスクボードが消え、入れるとまた出る
  const head = page.locator("button[aria-expanded]", { hasText: "プロジェクト" })
  await expect(head).toHaveAttribute("aria-expanded", "false")
  // 閉じている間は、見出しの帯の下に線を引かない（枠の下端と二重にしない）。開くと引く
  const band = head.locator("..")
  const bandLine = () => band.evaluate(e => getComputedStyle(e).borderBottomColor)
  await expect.poll(bandLine).toBe("rgba(0, 0, 0, 0)")
  await head.click()
  await expect.poll(bandLine).not.toBe("rgba(0, 0, 0, 0)")
  const check = page.getByRole("checkbox", { name: first.name })
  await expect(check).toBeChecked()
  await check.uncheck()
  await expect(board).toHaveCount(0)
  await check.check()
  await expect(board).toBeVisible()

  // レーンの最大化: ほかのレーンが畳まれ、タスクボードの置き場は、退いたワークルームの下の端まで広がる。元に戻すと戻る
  const lanes = board.locator("[data-lane]")
  const target = board.locator(`[data-lane="${lane}"]`)
  const area = page.locator("[data-boards-area]")
  const roomBottom = await page.locator("[data-workroom-panel]").evaluate(e => e.getBoundingClientRect().bottom)
  await target.getByRole("button", { name: "最大化" }).click()
  await expect(target).toHaveAttribute("data-max", "true")
  await expect(lanes.nth(1)).toHaveAttribute("data-folded", "true")
  await expect.poll(() => area.evaluate(e => Math.round(e.getBoundingClientRect().bottom))).toBe(Math.round(roomBottom))
  // レーンの最大化の間は、レーンのボタンも、タスクボードの題の帯のボタンも「元の大きさに戻す」になる
  await expect(board.getByRole("button", { name: "元の大きさに戻す" })).toHaveCount(2)
  await target.getByRole("button", { name: "元の大きさに戻す" }).click()
  await expect(target).toHaveAttribute("data-max", "false")

  // 並べ方の一覧: 開いて、Esc で閉じる
  await target.getByRole("button", { name: "並べ方" }).click()
  await expect(page.getByText("優先度").first()).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(target.getByRole("button", { name: "並べ方" })).toHaveAttribute("aria-expanded", "false")

  // 並べ方は画面の場所に入り、読み直しても残る: id を昇順にすると並びが逆になり、読み直しても逆のまま
  const order = () => target.locator("[data-card]").evaluateAll(els => els.map(e => e.getAttribute("data-card")))
  const descending = await order()
  await target.getByRole("button", { name: "並べ方" }).click()
  await page.getByRole("button", { name: "idの向き" }).click()
  await expect(page.getByRole("button", { name: "idの向き" })).toHaveText("昇順 ↑")
  await expect.poll(order).toEqual(descending.slice().reverse())
  await page.keyboard.press("Escape")
  await expect.poll(() => page.url()).toContain("lane-sorts")
  await page.reload()
  await expect(target.locator("[data-card]").first()).toBeVisible()
  await expect.poll(order).toEqual(descending.slice().reverse())
  await target.getByRole("button", { name: "並べ方" }).click()
  await expect(page.getByRole("button", { name: "idの向き" })).toHaveText("昇順 ↑")
})

test("担当の 2 人目のチケットでも、作業中のレーンへ入れると現在のタスクに出て、ボードで見るを押すと、出ていないタスクボードが出て、鳥がチケットカードに立ち寄り、色が付いて、飛び去ると消える", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const first = (await storedRecords<Row>(page.request, "@matomezu/taskboard:project"))[0]!
  const lane = first.lanes!.find(l => l.kind === "lane")!.id
  // 利用者が、そのレーンを作業中のレーンにする
  const updated = await userPerform(
    page,
    "@matomezu/taskboard:project-update",
    { workingLane: lane },
    { record: first.id },
  )
  expect(updated.ok).toBe(true)
  const added = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: first.id, name: "立ち寄り先", lane: "unsorted" },
  })
  const ticket = (await fullIds(page, added.result!)).ticket!
  // タスクボードを隠してから、ワークルームを選ぶ（現在のタスクはまだなし）
  const own = (await storedRecords<Row>(page.request, "@matomezu/taskboard:ticket")).find(t => t.id === ticket)!
    .createdBy!.workroom!.id
  await page.locator("button[aria-expanded]", { hasText: "プロジェクト" }).click()
  await page.getByRole("checkbox", { name: first.name }).uncheck()
  await expect(page.locator(`[data-board="${first.id}"]`)).toHaveCount(0)
  await page.locator(`[data-workroom="${own}"]`).getByRole("button").first().click()
  const task = page.locator('[data-column="task"]')
  await expect(task).toContainText("なし")
  // 利用者が足した空のワークルームを主担当に、AI が自分のワークルームを 2 人目の担当にして、作業中のレーンへ入れると、現在のタスクにそのチケットが出る
  const roomAdded = await userPerform(page, "@matomezu/base:workroom-add", {
    name: "主担当",
    bird: "@matomezu/base:bird-kind-inko",
  })
  const lead = roomAdded.result!.workroom
  expect(
    (
      await aiPerform(page, {
        action: "@matomezu/taskboard:ticket-update",
        args: { assignees: [lead, own], lane },
        on: { record: ticket },
      })
    ).ok,
  ).toBe(true)
  await expect(task).toContainText("立ち寄り先")
  await task.getByRole("button", { name: "ボードで見る" }).click()

  // タスクボードが出て、鳥が来て、チケットカードに色が付く
  const card = page.locator(`[data-card="${ticket}"]`)
  await expect(card).toBeVisible()
  await expect(page.locator("[data-card-visit]")).toBeVisible({ timeout: 10_000 })
  await expect(card).toHaveAttribute("data-lit", "true")
  // 鳥が飛び去ると、鳥も色も消える
  await expect(page.locator("[data-card-visit]")).toHaveCount(0, { timeout: 10_000 })
  await expect(card).toHaveAttribute("data-lit", "false")
})

test("書庫の画面で、参加者の行の照準を押すと、プロジェクトの画面に替わり、鳥がそのワークルームのカレントチケットのチケットカードに立ち寄る", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const first = (await storedRecords<Row>(page.request, "@matomezu/taskboard:project"))[0]!
  const lane = first.lanes!.find(l => l.kind === "lane")!.id
  const updated = await userPerform(
    page,
    "@matomezu/taskboard:project-update",
    { workingLane: lane },
    { record: first.id },
  )
  expect(updated.ok).toBe(true)
  const added = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: first.id, name: "照準の行き先", lane: "unsorted" },
  })
  const ticket = (await fullIds(page, added.result!)).ticket!
  // 利用者が足した空のワークルームを担当にして、作業中のレーンへ入れる（そのワークルームのカレントチケットになる）
  const roomAdded = await userPerform(page, "@matomezu/base:workroom-add", {
    name: "照準",
    bird: "@matomezu/base:bird-kind-inko",
  })
  const room = roomAdded.result!.workroom
  expect(
    (
      await aiPerform(page, {
        action: "@matomezu/taskboard:ticket-update",
        args: { assignees: [room], lane },
        on: { record: ticket },
      })
    ).ok,
  ).toBe(true)
  // 新しいチケットを手前に並べ、まだ描かれていない末尾のカードまで鳥を案内する
  const headers = await joinedAiAuth()
  for (let k = 0; k < 3; k++) {
    const actions = Array.from({ length: 10 }, (_, i) => ({
      action: "@matomezu/taskboard:ticket-add",
      args: { project: first.id, name: `手前のチケット ${k * 10 + i}`, lane },
    }))
    const added = await (await page.request.post("/api/ai/perform", { headers, data: { actions } })).json()
    expect(added.ok, JSON.stringify(added)).toBe(true)
  }
  await expect(page.locator(`[data-card-space="${ticket}"]`)).toHaveCount(1)
  const row = page.locator(`[data-workroom="${room}"]`)
  await expect(row).toContainText("照準の行き先")
  await openLibraryScreen(page)
  // プロジェクトの画面は、書庫の画面の間は描いたまま隠れている（inert）
  // 照準を押すと、プロジェクトの画面に移ってチケットカードを照らす
  const card = page.locator(`[data-card="${ticket}"]`)
  const pane = page.locator(`[data-board="${first.id}"]`).locator("xpath=ancestor::*[@data-shown][1]")
  await expect(pane).toHaveAttribute("data-shown", "false")
  await row.locator("[data-visit-mark]").click()

  await expect(pane).toHaveAttribute("data-shown", "true")
  await expect(card).toBeVisible()
  await expect(page.locator("[data-card-visit]")).toBeVisible({ timeout: 10_000 })
  await expect(card).toHaveAttribute("data-lit", "true")
})

test("レーンのタイトル帯をドラッグすると、レーンが左右に入れ替わり、離す前は入るすき間に線が出る", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const first = (await storedRecords<Row>(page.request, "@matomezu/taskboard:project"))[0]!
  const board = page.locator(`[data-board="${first.id}"]`)
  await boardEntered(board) // 動いている間の位置でつかむと、別の所を運ぶことになる
  const lanes = board.locator("[data-lane]")
  const ids = async () => lanes.evaluateAll(els => els.map(e => e.getAttribute("data-lane")))
  const before = await ids()
  expect(before.length).toBeGreaterThan(1)
  const [a, b] = before as [string, string]

  // タイトル帯の字は選べない
  await expect(lanes.nth(1).locator("> div").first()).toHaveCSS("user-select", "none")

  // つかんで先頭のレーンの上へ運ぶと、先頭の手前（左の辺）に印が出て、離すと入れ替わる
  const handle = lanes.nth(1).locator("> div").first()
  const from = (await handle.boundingBox())!
  const over = (await lanes.nth(0).boundingBox())!
  await page.mouse.move(from.x + 40, from.y + 6)
  await page.mouse.down()
  await page.mouse.move(over.x + 40, over.y + 60, { steps: 8 })
  await expect(lanes.nth(0)).toHaveAttribute("data-drop", "before")
  // 印はレーンの間に描くので、レーンの枠の外が切られない（overflow-clip-margin の無い Safari では、印を出す間だけ切らない）
  expect(
    await lanes
      .nth(0)
      .evaluate(el => CSS.supports("overflow-clip-margin", "8px") || getComputedStyle(el).overflowX === "visible"),
  ).toBe(true)
  // なぞった所の字も選ばれない
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("")
  await page.mouse.up()
  await expect.poll(ids).toEqual([b, a, ...before.slice(2)])

  // 戻す
  await lanes.nth(1).locator("> div").first().dragTo(lanes.nth(0))
  await expect.poll(ids).toEqual(before)
})

test("一覧でプロジェクトをつまみで入れ替えても、チェックはプロジェクトに付いて行く", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  expect(
    (await aiPerform(page, { action: "@matomezu/taskboard:project-add", args: { name: "二つ目", prefix: "SW-" } })).ok,
  ).toBe(true)
  const head = page.locator("button[aria-expanded]", { hasText: "プロジェクト" })
  if ((await head.getAttribute("aria-expanded")) === "false") await head.click()
  const rows = page.locator("li[data-project]")
  const state = async () =>
    rows.evaluateAll(els =>
      els.map(e => `${e.getAttribute("data-project")}:${(e.querySelector("input") as HTMLInputElement).checked}`),
    )
  await expect(rows).toHaveCount((await storedRecords<Row>(page.request, "@matomezu/taskboard:project")).length)
  const before = await state()
  // 行の位置が落ち着いてから（足したばかりのプロジェクトで並びが描き直される間につかまない）、つまみを先頭の行の上へ運ぶ。先頭の手前に印が出てから離す
  const handle = rows.nth(1).locator("span").first()
  let last = ""
  await expect
    .poll(
      async () => {
        const now = JSON.stringify([await handle.boundingBox(), await rows.nth(0).boundingBox()])
        const same = now === last
        last = now
        return same
      },
      { intervals: [100] },
    )
    .toBe(true)
  const from = (await handle.boundingBox())!
  const over = (await rows.nth(0).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(over.x + over.width / 2, over.y + 2, { steps: 8 })
  await expect(rows.nth(0)).toHaveAttribute("data-drop", "before")
  await page.mouse.up()
  // 入れ替わっても、各プロジェクトのチェックの有無はそのまま
  await expect.poll(async () => (await state()).slice().sort()).toEqual(before.slice().sort())
  await expect.poll(async () => (await state())[0]).toBe(before[1])
})

test("完了のアクションで、チケットカードが完了のレーンへ移る。ほかの道で完了のレーンへ入れることは断られる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const first = (await storedRecords<Row>(page.request, "@matomezu/taskboard:project"))[0]! as {
    id: string
    doneLane?: string
  } & {
    lanes?: { kind: string; id: string }[]
  }
  const todo = first.lanes!.find(l => l.kind === "lane")!.id
  expect(typeof first.doneLane).toBe("string") // 最初のプロジェクトは、完了のレーンが最初から決まっている
  const added = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: first.id, name: "完了させるチケット", lane: todo },
  })
  const ticket = added.result?.ticket as string
  const board = page.locator(`[data-board="${first.id}"]`)
  await boardEntered(board)
  const card = board.locator("[data-card]", { hasText: "完了させるチケット" })
  await expect(card).toBeVisible()
  // ほかの道で完了のレーンへは入れない
  const moved = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-update",
    args: { lane: first.doneLane },
    on: { record: ticket },
  })
  expect(moved.ok).toBe(false)
  const done = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-complete",
    args: {},
    on: { record: ticket },
  })
  expect(done.ok).toBe(true)
  await expect(
    board.locator(`[data-lane="${first.doneLane}"]`).locator("[data-card]", { hasText: "完了させるチケット" }),
  ).toBeVisible()
})

test("ワークルームの枠の履歴に、そのワークルームが関わったチケット履歴の行が、チケットの番号と題のバッヂを添えて出て、番号を押すとボードでそのチケットカードに鳥が立ち寄る（カードの無いチケットの番号は押せない）", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const first = (await storedRecords<Row>(page.request, "@matomezu/taskboard:project"))[0]!
  const lane = first.lanes!.find(l => l.kind === "lane")!.id
  const added = await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: first.id, name: "枠の行", lane },
  })
  const ticket = ((await fullIds(page, added.result)) as { ticket: string }).ticket
  const own = (await storedRecords<Row>(page.request, "@matomezu/taskboard:ticket")).find(t => t.id === ticket)!
    .createdBy!.workroom!.id
  await page.locator(`[data-workroom="${own}"]`).getByRole("button").first().click()
  const history = page.locator('[data-column="history"]')
  await expect(history).toContainText("起票")
  await expect(history).toContainText("担当なし")
  // 未分類のチケット（未分類は出ていない）は、カードがボードに無いので、番号を押せない
  await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project: first.id, name: "未分類の行", lane: "unsorted" },
  })
  await expect(history.getByRole("button", { name: /0002$/ })).toBeDisabled()
  // 番号を押すと［ボードで見る］と同じく、タスクボードが出て、鳥がチケットカードに立ち寄る
  await history.getByRole("button", { name: /0001$/ }).first().click()
  await expect(page.locator(`[data-card="${ticket}"]`)).toBeVisible()
  await expect(page.locator("[data-card-visit]")).toBeVisible({ timeout: 10_000 })
})

test("カードの多いレーンを途中までスクロールしてボードを最大化・元に戻すと、止まっている間も遠いカードを描かず、位置も高さも変わらず、遠いカードの伝言はどこにも出ない", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  await addProject(page)
  const project = (await storedRecords<Row>(page.request, "@matomezu/taskboard:project"))[0]!
  const lane = project.lanes!.find(l => l.kind === "lane")!.id
  const headers = await joinedAiAuth()
  for (let k = 0; k < 10; k++) {
    const actions = Array.from({ length: 10 }, (_, i) => ({
      action: "@matomezu/taskboard:ticket-add",
      args: {
        project: project.id,
        name: `チケット ${k * 10 + i}${i === 5 ? "長い名前が折り返す".repeat(4) : ""}`,
        lane,
      },
    }))
    const added = await (await page.request.post("/api/ai/perform", { headers, data: { actions } })).json()
    expect(added.ok, JSON.stringify(added)).toBe(true)
  }
  const board = page.locator(`[data-board="${project.id}"]`)
  const cards = board.locator(`[data-lane="${lane}"] [data-settling]`)
  const slots = cards.locator("[data-card], [data-card-space]")
  await expect(slots).toHaveCount(100)
  await expect(slots.last()).toHaveAttribute("data-card-space")
  const box = await boardEntered(board)
  // 最大化した折り返しの列も、横へ送ると末尾まで読める
  const target = board.locator(`[data-lane="${lane}"]`)
  await target.getByRole("button", { name: "最大化" }).click()
  await expect(cards).toHaveAttribute("data-wrap", "true")
  await expect(slots.last()).toHaveAttribute("data-card-space")
  await cards.evaluate(e => {
    e.scrollLeft = e.scrollWidth
  })
  await expect(slots.last()).toContainText("チケット 0")
  await expect(slots.last()).toBeInViewport()
  await target.getByRole("button", { name: "元の大きさに戻す" }).click()
  await expect(cards).toHaveAttribute("data-wrap", "false")
  await boardEntered(board)
  await cards.evaluate(e => {
    e.scrollTop = 0
  })
  await expect(slots.nth(1)).toBeInViewport()
  // 上から 2 枚目のカードに伝言を付けてから、そのカードが見えない所までスクロールする
  await page.mouse.move(box.x + box.width - 20, box.y + box.height - 20)
  await page.mouse.down({ button: "right" })
  await expect(picker(page)).toBeVisible()
  await page.mouse.up({ button: "right" })
  await pickTool(page, "鳥ツール")
  await cards.locator("[data-card]").nth(1).click()
  await noteText(tellStand(page)).fill("遠いカードの伝言")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  const bubble = page.getByRole("button", { name: "伝言を開く" })
  await expect(bubble).toBeVisible()
  await cards.evaluate(e => {
    e.scrollTop = e.scrollHeight / 2
  })
  await expect(slots.nth(1)).toHaveAttribute("data-card-space")
  const place = () => cards.evaluate(e => ({ top: e.scrollTop, height: e.scrollHeight }))
  await expect(bubble).toHaveCount(0)
  // 動く間も含めて、伝言の吹き出しが描かれた回数
  await page.evaluate(() => {
    const seen = window as unknown as { __notes: number }
    seen.__notes = 0
    const look = () => {
      if (document.querySelector('button[aria-label="伝言を開く"]')?.checkVisibility()) seen.__notes++
      requestAnimationFrame(look)
    }
    look()
  })
  const before = await place()
  for (const name of ["最大化", "元の大きさに戻す"]) {
    await board.getByRole("button", { name, exact: true }).first().click()
    await boardEntered(board)
    await expect(slots.nth(1)).toHaveAttribute("data-card-space")
    expect(await place()).toEqual(before)
  }
  expect(await page.evaluate(() => (window as unknown as { __notes: number }).__notes)).toBe(0)

  // 末尾へ飛んでもカードを作り、フォーカスのあるカードを残したまま先頭へ戻れる
  await cards.evaluate(e => {
    e.scrollTop = e.scrollHeight
  })
  await expect(slots.last()).toContainText("チケット 0")
  await slots.last().focus()
  await cards.evaluate(e => {
    e.scrollTop = 0
  })
  await expect(slots.nth(1)).toHaveAttribute("data-card")
  await expect(bubble).toContainText("遠いカードの伝言")
  await expect(slots.last()).toBeFocused()
  await page.keyboard.press("Shift+Tab")
  await expect(slots.nth(98)).toBeFocused()
  await expect(slots.nth(98)).toContainText("チケット 1")
  await page.keyboard.press("Tab")
  await expect(slots.last()).toBeFocused()
  await expect(slots.last()).toBeInViewport()
})
