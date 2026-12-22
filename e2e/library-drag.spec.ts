// 書庫の行のドラッグ: 行の間・フォルダの上・ゴミ箱の行へ落とす

import type { Locator } from "@playwright/test"
import { expect, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"

test("書庫の行をドラッグして、行の間（その位置へ）・フォルダの上（中へ）・ゴミ箱の行へ落とせる。名前が重なれば確かめる。少し動かしただけ・落としたあとの click は、選ぶ・開く操作にならない", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  const made = async (title: string, into?: string) => {
    const done = await aiPerform(page, {
      action: "@matomezu/base:folder-create",
      args: { title, into: into ?? "library-home" },
    })
    expect(done).toMatchObject({ ok: true })
    return (done.result as { folder: string }).folder
  }
  const box = await made("ドラッグの箱")
  await made("ドラッグ ア")
  await made("ドラッグ イ")
  await made("ドラッグ ア", box)
  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const icon = (name: string) => home.getByRole("button", { name, exact: true })
  const names = async () => (await home.getByRole("button").allInnerTexts()).filter(n => n.startsWith("ドラッグ"))
  // 行 from を掴んで、行 to の、幅（高さ）の at の所へ落とす
  const dragTo = async (from: Locator, to: Locator, at: { x: number; y: number }) => {
    await from.hover() // 開く動きが止まるまで待つ
    await to.scrollIntoViewIfNeeded()
    const a = (await from.boundingBox())!
    const b = (await to.boundingBox())!
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 2 })
    await page.mouse.move(b.x + b.width * at.x, b.y + b.height * at.y, { steps: 4 })
  }
  await expect.poll(names).toEqual(["ドラッグの箱", "ドラッグ ア", "ドラッグ イ"])

  // 少し動かしただけでは掴まない（選ぶだけ）。2 回押しで中へ入るのも、そのまま
  await icon("ドラッグ イ").hover()
  const first = (await icon("ドラッグ イ").boundingBox())!
  await page.mouse.move(first.x + 20, first.y + 20)
  await page.mouse.down()
  await page.mouse.move(first.x + 22, first.y + 21)
  await page.mouse.up()
  await expect(icon("ドラッグ イ")).toHaveAttribute("aria-pressed", "true")
  await expect.poll(names).toEqual(["ドラッグの箱", "ドラッグ ア", "ドラッグ イ"])

  // アイコンの間へ: イ を、箱の前へ。掴んだ行は薄くなり、落とす所に線が出る
  await dragTo(icon("ドラッグ イ"), icon("ドラッグの箱"), { x: 0.1, y: 0.5 })
  await expect(icon("ドラッグ イ")).toHaveAttribute("data-dragging", "true")
  await expect(icon("ドラッグの箱")).toHaveAttribute("data-drop", "before")
  await page.mouse.up()
  await expect.poll(names).toEqual(["ドラッグ イ", "ドラッグの箱", "ドラッグ ア"])
  // 落としたあとの click で、落とした先の行を選んだり開いたりしない（選んでいた イ のまま）
  await expect(icon("ドラッグ イ")).toHaveAttribute("aria-pressed", "true")
  await expect(icon("ドラッグの箱")).toHaveAttribute("aria-pressed", "false")

  // 落とせない所（自分の上・同じ場所）では、色も線も出ず、離しても何も変わらない
  await dragTo(icon("ドラッグ イ"), icon("ドラッグの箱"), { x: 0.1, y: 0.5 })
  await expect(home.locator("[data-drop]")).toHaveCount(0)
  await page.mouse.up()
  await expect.poll(names).toEqual(["ドラッグ イ", "ドラッグの箱", "ドラッグ ア"])

  // Escape で取り消す
  await dragTo(icon("ドラッグ ア"), icon("ドラッグ イ"), { x: 0.1, y: 0.5 })
  await expect(icon("ドラッグ イ")).toHaveAttribute("data-drop", "before")
  await page.keyboard.press("Escape")
  await expect(home.locator("[data-drop], [data-dragging]")).toHaveCount(0)
  await page.mouse.up()
  await expect.poll(names).toEqual(["ドラッグ イ", "ドラッグの箱", "ドラッグ ア"])

  // フォルダの上（中へ）: イ を箱の中へ。行に色が付く
  await dragTo(icon("ドラッグ イ"), icon("ドラッグの箱"), { x: 0.5, y: 0.5 })
  await expect(icon("ドラッグの箱")).toHaveAttribute("data-drop", "into")
  await page.mouse.up()
  await expect.poll(names).toEqual(["ドラッグの箱", "ドラッグ ア"])

  // 名前が重なる: ア を、ツリーの箱の行へ（中に ア が在る）。番号を付けて入る
  await dragTo(icon("ドラッグ ア"), tree.getByRole("button", { name: "ドラッグの箱", exact: true }), { x: 0.5, y: 0.5 })
  await page.mouse.up()
  const asked = page.getByRole("alertdialog").or(page.getByRole("dialog"))
  await expect(asked).toContainText("同じ名前があります")
  await expect(asked).toContainText("ドラッグ ア 2")
  await asked.getByRole("button", { name: "番号を付ける" }).click()
  await expect.poll(names).toEqual(["ドラッグの箱"])

  // ツリーの、中をしまっている行の上で少し待つと、中が出る。その中の行の間へ落とす（ア 2 を、イ の前へ）
  await icon("ドラッグの箱").dblclick()
  const inside = page.getByRole("list", { name: "ドラッグの箱 の中身" })
  await expect(inside.getByRole("button")).toHaveText(["ドラッグ ア", "ドラッグ イ", "ドラッグ ア 2"])
  await dragTo(
    inside.getByRole("button", { name: "ドラッグ ア 2" }),
    tree.getByRole("button", { name: "ドラッグの箱", exact: true }),
    { x: 0.5, y: 0.5 },
  )
  const row = tree.getByRole("button", { name: "ドラッグ イ", exact: true })
  await expect(row).toBeVisible()
  const at = (await row.boundingBox())!
  await page.mouse.move(at.x + at.width / 2, at.y + 2, { steps: 3 })
  await expect(row).toHaveAttribute("data-drop", "before")
  await page.mouse.up()
  await expect(inside.getByRole("button")).toHaveText(["ドラッグ ア", "ドラッグ ア 2", "ドラッグ イ"])

  // ゴミ箱の行へ落とすと、ゴミ箱に入る。Ctrl+Z で戻る
  await dragTo(inside.getByRole("button", { name: "ドラッグ イ" }), tree.getByRole("button", { name: "ゴミ箱" }), {
    x: 0.5,
    y: 0.5,
  })
  await expect(tree.getByRole("button", { name: "ゴミ箱" })).toHaveAttribute("data-drop", "into")
  await page.mouse.up()
  await expect(inside.getByRole("button")).toHaveText(["ドラッグ ア", "ドラッグ ア 2"])
  await inside.getByRole("button", { name: "ドラッグ ア", exact: true }).click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(inside.getByRole("button")).toHaveText(["ドラッグ ア", "ドラッグ ア 2", "ドラッグ イ"])

  // 書庫ホームで何も選ばずに、ゴミ箱の行へ落としても入る
  await page.getByRole("navigation", { name: "場所" }).getByRole("button", { name: "書庫" }).click()
  await expect(home.locator('[aria-pressed="true"]')).toHaveCount(0)
  await dragTo(icon("ドラッグの箱"), tree.getByRole("button", { name: "ゴミ箱" }), { x: 0.5, y: 0.5 })
  await page.mouse.up()
  await expect(icon("ドラッグの箱")).toHaveCount(0)
})

test("書庫のツリーで行をドラッグして上か下の端へ寄せると、ツリーがその向きへスクロールし、見えていなかった行へも落とせる", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await page.setViewportSize({ width: 1280, height: 720 })
  const names = Array.from({ length: 40 }, (_, i) => `スクロール ${String(i + 1).padStart(2, "0")}`)
  for (const title of names) {
    const done = await aiPerform(page, {
      action: "@matomezu/base:folder-create",
      args: { title, into: "library-home" },
    })
    expect(done).toMatchObject({ ok: true })
  }
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const row = (name: string) => tree.getByRole("button", { name, exact: true })
  const top = () => tree.evaluate(el => el.scrollTop)
  await expect(row(names[names.length - 1]!)).toBeAttached()
  expect(await tree.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  const frame = (await tree.boundingBox())!
  // ツリーの見えている下の端（窓の外へはみ出していれば、窓の下の端）
  const bottom = Math.min(frame.y + frame.height, 720)

  // 一番上の行を掴んで、ツリーの下の端へ寄せたまま待つ。ポインタを動かさなくてもスクロールし続け、一番下の行が見えてくる
  const first = row(names[0]!)
  await first.hover()
  const a = (await first.boundingBox())!
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
  await page.mouse.down()
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, { steps: 2 })
  await page.mouse.move(a.x + a.width / 2, bottom - 4, { steps: 4 })
  await expect.poll(top).toBeGreaterThan(0)
  await expect(row(names[names.length - 1]!)).toBeInViewport()
  // 一番下の行が見えはじめてもスクロールは下の端まで続くので、止まってから行の位置を測る（測ったあとに行が上へずれると、中へにならない）
  await expect.poll(() => tree.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(1)
  // 見えてきた一番下の行の上（中へ）に落とす
  const last = (await row(names[names.length - 1]!).boundingBox())!
  await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2, { steps: 4 })
  await expect(row(names[names.length - 1]!)).toHaveAttribute("data-drop", "into")
  await page.mouse.up()
  await expect(row(names[0]!)).toHaveCount(0)

  // ツリーの上の端を越えて（検索の入力の上へ）寄せても、上へスクロールする
  const second = row(names[1]!)
  await tree.evaluate(el => {
    el.scrollTop = el.scrollHeight
  })
  const scrolled = await top()
  const b = (await row(names[names.length - 2]!).boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2 + 10, b.y + b.height / 2 + 10, { steps: 2 })
  await page.mouse.move(b.x + b.width / 2, frame.y - 10, { steps: 4 })
  await expect.poll(top).toBeLessThan(scrolled)
  await expect(second).toBeInViewport()
  await page.keyboard.press("Escape")
  await page.mouse.up()
})
