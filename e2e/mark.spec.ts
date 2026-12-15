import { expect, test } from "./fixtures"
import { joinedAiIn } from "./helpers/ai"
import { addList, addRow } from "./helpers/list"
import { pointOut } from "./helpers/note"
import { addBox, items } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

const right = (box: { x: number; width: number } | null) => (box ? box.x + box.width : Number.NaN)

// 飛んでくる・顔を出す動きは単体のテスト（mark-flight）が見る。ここは動きを減らす設定で、降りた所だけを見る
test("箱の右クリックの「AIに伝える」のスタンドの「示す」で、送り先のワークルームの鳥が箱の上の辺に乗る。押すと「外す？」が出て、はいで外れる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  await pointOut(page, box)
  const bird = page.getByRole("button", { name: "e2eへのマーク" })
  await expect(bird).toHaveCount(1)
  // 足元は、押したブロックの上の辺のあたり（箱の中の字を押すと、そのブロックに付ける）
  const b = (await box.locator("[data-block]").boundingBox())!
  const w = (await bird.boundingBox())!
  expect(Math.abs(w.y + w.height - b.y)).toBeLessThan(12)
  await bird.click()
  const ask = page.getByRole("group", { name: "外す？" })
  await expect(ask).toBeVisible()
  // 鳥から「はい」へ、ポインタを少しずつ動かしても吹き出しは消えない
  const yes = page.getByRole("button", { name: "はい" })
  const y = (await yes.boundingBox())!
  await page.mouse.move(y.x + y.width / 2, y.y + y.height / 2, { steps: 20 })
  await expect(ask).toBeVisible()
  await page.mouse.down()
  await page.mouse.up()
  await expect(bird).toHaveCount(0)
})

test("1 つの箱のマークは 1 つで、別の送り先で示すと置き換わり、その送り先の鳥になる。ほかを押すかポインタが離れると「外す？」が隠れる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  const box = items(page).filter({ hasText: "一" })
  await joinedAiIn(page, "梟の部屋", "@matomezu/base:bird-kind-fukurou")
  await joinedAiIn(page, "燕の部屋", "@matomezu/base:bird-kind-tsunagidori")
  await pointOut(page, box, "梟の部屋")
  await expect(page.getByRole("button", { name: "梟の部屋へのマーク" })).toHaveCount(1)
  await pointOut(page, box, "燕の部屋")
  await expect(page.getByRole("button", { name: "梟の部屋へのマーク" })).toHaveCount(0)
  const bird = page.getByRole("button", { name: "燕の部屋へのマーク" })
  await bird.click()
  const ask = page.getByRole("group", { name: "外す？" })
  await expect(ask).toBeVisible()
  await page.mouse.click(10, 400)
  await expect(ask).toHaveCount(0)
  await expect(bird).toHaveCount(1)
  // ポインタが離れたまま少し経っても隠れる
  await bird.click()
  await expect(ask).toBeVisible()
  await page.mouse.move(10, 400)
  await expect(ask).toHaveCount(0)
})

test("箱の上の辺が画面の外に出ると、鳥はマークポインタ（鳥の顔の丸）に替わって画面の縁に付く。押すと紙がずれて箱が見え、鳥に戻る", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 900, height: 560 })
  await openFirstBook(page)
  await addBox(page, 200, 150, "一")
  await pointOut(page, items(page).filter({ hasText: "一" }))
  const bird = page.getByRole("button", { name: "e2eへのマーク", exact: true })
  await expect(bird).toHaveCount(1)
  const stage = (await page.locator("[data-stage]").boundingBox())!
  // 紙を上へずらして、箱を画面の上の外へ出す
  // ステージの下の縁に沿うボタンの並びに当たらない所で回す
  await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height - 80)
  await page.mouse.wheel(0, 300)
  const pointer = page.getByRole("button", { name: "一を見せる" })
  await expect(pointer).toHaveCount(1)
  await expect(bird).toHaveCount(0)
  const s = (await pointer.boundingBox())!
  expect(s.width).toBe(24)
  expect(Math.abs(s.y - stage.y - 4)).toBeLessThan(2) // 画面の上の縁に付く
  await pointer.click()
  await expect(bird).toHaveCount(1)
  await expect(pointer).toHaveCount(0)
  const box = (await items(page).filter({ hasText: "一" }).boundingBox())!
  expect(box.y).toBeGreaterThan(stage.y)
})

test("リストの中のスクロールで行の上の辺が隠れると、鳥はマークポインタに替わってリストの行の並びの縁に付き、リストが画面の外なら画面の縁に付く。押すとリストが画面に戻り、中もスクロールして行を見せる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 560, height: 480 })
  await openFirstBook(page)
  const list = await addList(page, "多い")
  for (const n of [1, 2, 3, 4, 5]) await addRow(page, list, `行 ${n}`)
  const rows = list.locator("ul").locator("..")
  const last = list.getByRole("listitem").last()
  await pointOut(page, last)
  const bird = page.getByRole("button", { name: "e2eへのマーク", exact: true })
  const pointer = page.getByRole("button", { name: "行 5を見せる" })
  await expect(bird).toHaveCount(1)
  // 行の並びを上へ戻して、印を付けた行をリストの下に隠す
  await rows.evaluate(el => {
    el.scrollTop = 0
  })
  await expect(pointer).toHaveCount(1)
  await expect(bird).toHaveCount(0)
  const seen = (await rows.boundingBox())!
  const p = (await pointer.boundingBox())!
  expect(Math.abs(p.y + p.height - (seen.y + seen.height - 4))).toBeLessThan(2) // 行の並びの下の縁に付く
  // 紙を左へずらして、リストごと画面の左の外へ出すと、画面の左の縁に付く
  const stage = (await page.locator("[data-stage]").boundingBox())!
  await page.mouse.move(stage.x + stage.width - 20, stage.y + 60)
  await page.mouse.wheel(800, 0)
  await expect.poll(async () => right(await rows.boundingBox())).toBeLessThan(stage.x)
  await expect.poll(async () => Math.abs((await pointer.boundingBox())!.x - stage.x - 4)).toBeLessThan(2)
  await pointer.click()
  await expect(bird).toHaveCount(1)
  await expect(pointer).toHaveCount(0)
  const box = (await rows.boundingBox())!
  const row = (await last.boundingBox())!
  expect(box.x).toBeGreaterThan(stage.x)
  expect(row.y).toBeGreaterThanOrEqual(box.y - 1)
  expect(row.y + row.height).toBeLessThanOrEqual(box.y + box.height + 1)
})
