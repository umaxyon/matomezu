// 鳥ツール: 押した物 1 つのそばに AI に伝えるスタンドを出す。下の物は選ばれず、書き始めず、スタンドはいつもどおり使える
import { expect, joinedAiAuth, test } from "./fixtures"
import { addList, addRow } from "./helpers/list"
import { noteText, tellStand } from "./helpers/note"
import { addBox, items, onPaper } from "./helpers/paper"
import { picker, pickTool, switchTool } from "./helpers/tool-picker"
import { openFirstBook } from "./helpers/url"

test("鳥ツールで箱を押すと、箱は選ばれず、そばに AI に伝えるスタンドが出る。乗せた物には枠が出て、ダブルクリックでも書き始めない。スタンドで伝言を付けられる。物の右クリックではメニューを出さない", async ({
  page,
}) => {
  await joinedAiAuth()
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  const at = await onPaper(page, 500, 400)
  await page.mouse.click(at.x, at.y) // 置いた箱を選ばないでおく
  await expect(box).toHaveAttribute("data-selected", "false")
  await page.keyboard.press("Space")
  await expect(picker(page).locator(":scope > button:not([data-menu-command])")).toHaveCount(3)
  await pickTool(page, "鳥ツール")
  await expect(picker(page)).toHaveCount(0)

  const b = (await box.boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  const frame = page.locator("[data-anchor-frame]")
  await expect(frame).toHaveCount(1)
  const f = (await frame.boundingBox())! // 箱の中の字に乗せたので、枠は箱の中のブロック
  await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2)
  await expect(box.getByRole("textbox")).toHaveCount(0)
  await expect(box).not.toHaveAttribute("data-selected", "true")
  await expect(tellStand(page)).toBeVisible()
  const s = (await tellStand(page).boundingBox())!
  expect(s.x).toBeGreaterThanOrEqual(f.x + f.width - 1) // スタンドは押した物（枠の物）の右

  await noteText(tellStand(page)).fill("ここを見て")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "伝言を開く" })).toHaveText("ここを見て")
  // 物の右クリックは、ブラウザのメニューも、物や窓のメニューも出さない（右クリックが物にも窓にも届かない）
  const reached = (target: typeof box) =>
    target.evaluate(el => {
      let heard = false
      const hear = () => {
        heard = true
      }
      window.addEventListener("contextmenu", hear)
      const stopped = !el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }))
      window.removeEventListener("contextmenu", hear)
      return { stopped, heard }
    })
  expect(await reached(box.getByText("一"))).toEqual({ stopped: true, heard: false })
  await box.click({ button: "right" })
  await expect(page.getByRole("menu")).toHaveCount(0)
})

test("ワークルームが無ければ、鳥ツールは押せない", async ({ page }) => {
  await openFirstBook(page)
  const at = await onPaper(page, 400, 300)
  await page.mouse.move(at.x, at.y)
  await page.keyboard.press("Space")
  await expect(picker(page).getByRole("button", { name: "鳥ツール" })).toBeDisabled()
})

test("鳥ツールの間も、ホイールは下のリストの行の並びをスクロールし、紙はずれない", async ({ page }) => {
  await joinedAiAuth()
  await openFirstBook(page)
  const list = await addList(page, "多い")
  for (const n of [1, 2, 3, 4, 5]) await addRow(page, list, `行 ${n}`)
  const rows = list.locator("ul").locator("..")
  const at = await onPaper(page, 600, 450)
  await page.mouse.click(at.x, at.y)
  await page.keyboard.press("Space")
  await pickTool(page, "鳥ツール")
  const paper = page.getByRole("img", { name: "紙" })
  const before = await paper.boundingBox()
  const r = (await rows.boundingBox())!
  await page.mouse.move(r.x + 20, r.y + 20)
  await page.mouse.wheel(0, 200)
  await expect.poll(() => rows.evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  expect(await paper.boundingBox()).toEqual(before)
})

test("鳥ツールで押したまま動かすと四角で囲み、全部入った物（入れ子なら一番外の物だけ）に付けるスタンドが出る。物の上から引き始めてもよい", async ({
  page,
}) => {
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  await addBox(page, 420, 150, "二")
  await addBox(page, 200, 400, "三")
  await addBox(page, 450, 600, "四")
  const at = await onPaper(page, 800, 800)
  await page.mouse.click(at.x, at.y)
  await page.keyboard.press("Space")
  await pickTool(page, "鳥ツール")

  // 「一」の上から「二」の右下まで囲む（「三」は入らない）
  const one = (await items(page).filter({ hasText: "一" }).boundingBox())!
  const two = (await items(page).filter({ hasText: "二" }).boundingBox())!
  await page.mouse.move(one.x - 10, one.y - 10)
  await page.mouse.down()
  await page.mouse.move(two.x + two.width + 10, two.y + two.height + 10, { steps: 8 })
  await expect(page.locator("[data-anchor-frame]")).toHaveCount(2)
  await page.mouse.up()
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("この二つ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)

  const view = (await (await page.request.get("/api/ai/view", { headers: ai })).json()) as { page: string }
  const read = (await (await page.request.get(`/api/ai/pages/${view.page}`, { headers: ai })).json()) as {
    annotations: { anchors: string[] }[]
    page: { items: { id: string }[] }
  }
  const idOf = (text: string) => read.page.items.find(i => JSON.stringify(i).includes(text))?.id
  expect([...(read.annotations[0]?.anchors ?? [])].sort()).toEqual([idOf("一"), idOf("二")].sort())

  // 物（「三」）の上から引き始めても、押した物を選ばずに囲む（「三」は全部は入らないので付かない）
  const three = (await items(page).filter({ hasText: "三" }).boundingBox())!
  const four = (await items(page).filter({ hasText: "四" }).boundingBox())!
  await page.mouse.move(three.x + three.width - 3, three.y + three.height - 3)
  await page.mouse.down()
  await page.mouse.move(four.x + four.width + 10, four.y + four.height + 10, { steps: 8 })
  await expect(page.locator("[data-anchor-frame]")).toHaveCount(1)
  await page.mouse.up()
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("四だけ")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  const again = (await (await page.request.get(`/api/ai/pages/${view.page}`, { headers: ai })).json()) as {
    annotations: { anchors: string[] }[]
  }
  expect(again.annotations[1]?.anchors).toEqual([idOf("四")])
})

test("四角で囲んで付けたマークの鳥を押すと、指す物すべてに枠が出る。書いている間も、付ける先すべてに枠が出る", async ({
  page,
}) => {
  await joinedAiAuth()
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  await addBox(page, 420, 150, "二")
  const at = await onPaper(page, 800, 800)
  await page.mouse.click(at.x, at.y)
  await page.keyboard.press("Space")
  await pickTool(page, "鳥ツール")
  const one = (await items(page).filter({ hasText: "一" }).boundingBox())!
  const two = (await items(page).filter({ hasText: "二" }).boundingBox())!
  await page.mouse.move(one.x - 10, one.y - 10)
  await page.mouse.down()
  await page.mouse.move(two.x + two.width + 10, two.y + two.height + 10, { steps: 8 })
  await page.mouse.up()
  await expect(tellStand(page)).toBeVisible()
  await expect(page.locator("[data-anchor-frame]")).toHaveCount(2)
  await tellStand(page).getByRole("button", { name: "示す", exact: true }).click()
  await expect(tellStand(page)).toHaveCount(0)
  await expect(page.locator("[data-anchor-frame]")).toHaveCount(0)

  await page.getByRole("button", { name: /へのマーク$/ }).click()
  await expect(page.locator("[data-anchor-frame]")).toHaveCount(2)
  await page.mouse.move(at.x, at.y, { steps: 5 }) // 離れると「外す？」と一緒に隠す
  await expect(page.locator("[data-anchor-frame]")).toHaveCount(0)
})

test("四角で囲むとき、リストの行の並びのスクロールで隠れた行は入らない", async ({ page }) => {
  const ai = await joinedAiAuth()
  await openFirstBook(page)
  const list = await addList(page, "多い")
  for (const n of [1, 2, 3, 4, 5, 6, 7, 8]) await addRow(page, list, `行 ${n}`)
  const rows = list.locator("ul").locator("..")
  const at = await onPaper(page, 600, 450)
  await page.mouse.click(at.x, at.y)
  await page.keyboard.press("Space")
  await pickTool(page, "鳥ツール")
  // 行の並びは下までスクロールしていて、上の行は隠れている。並びの下の端の少し上から、上へ大きくはみ出して囲む
  const r = (await rows.boundingBox())!
  const bottom = r.y + r.height - 2
  const tops = await list
    .locator("ul [data-anchor]")
    .evaluateAll(els => els.map(el => [el.getBoundingClientRect().top, el.getBoundingClientRect().bottom]))
  expect(tops.filter(([, b]) => (b ?? 0) <= r.y).length).toBeGreaterThan(0)
  // 右下（紙の上）から引き始めて、左上へ（ステージの外まで）
  await page.mouse.move(r.x + r.width + 5, bottom)
  await page.mouse.down()
  await page.mouse.move(r.x - 5, 1, { steps: 8 })
  await page.mouse.up()
  await expect(tellStand(page)).toBeVisible()
  await noteText(tellStand(page)).fill("見えている行")
  await tellStand(page).getByRole("button", { name: "伝言", exact: true }).click()
  const view = (await (await page.request.get("/api/ai/view", { headers: ai })).json()) as { page: string }
  const read = (await (await page.request.get(`/api/ai/pages/${view.page}`, { headers: ai })).json()) as {
    annotations: { anchors: string[] }[]
  }
  const shown = tops.filter(([t, b]) => (t ?? 0) >= r.y - 1 && (b ?? 0) <= bottom).length
  expect(shown).toBeGreaterThan(0)
  expect(read.annotations[0]?.anchors.length).toBe(shown)
})

test("書いている間に、選んだ箱がほかの窓で消えると、スタンドは理由を出して残り、Esc で閉じられる", async ({
  page,
  context,
}) => {
  await joinedAiAuth()
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  await switchTool(page, "@matomezu/base:bird")
  const b = (await box.boundingBox())!
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  await noteText(tellStand(page)).fill("ここを見て")

  const other = await context.newPage()
  await openFirstBook(other)
  const there = items(other).filter({ hasText: "一" })
  const o = (await there.boundingBox())!
  await other.mouse.click(o.x + 6, o.y + 6)
  await expect(there).toHaveAttribute("data-selected", "true")
  await other.keyboard.press("Delete")

  await expect(box).toHaveCount(0)
  await expect(tellStand(page).getByRole("status")).toHaveText("選んだ物が消えました鳥ツールで選び直してください")
  await expect(noteText(tellStand(page))).toHaveValue("ここを見て")
  await expect(tellStand(page).getByRole("button", { name: "伝言", exact: true })).toBeDisabled()
  await noteText(tellStand(page)).press("Escape")
  await expect(tellStand(page)).toHaveCount(0)
})
