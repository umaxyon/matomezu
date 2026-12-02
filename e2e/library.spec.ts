// 書庫の画面（コントロールセンターの中）: 左のツリーと中身の一覧で書庫を見て、フォルダへ入り、ブックを 2 回押して開く。ブックとフォルダを作り、矢印で選ぶ行を動かす

import { expect, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { storedBooks } from "./helpers/stored"
import { BOOK_SCREEN_DEF, urlCurrentScreen, urlStages } from "./helpers/url"

test("書庫でフォルダへ入るとパンくずが伸び、ブラウザの戻るで前のフォルダへ戻る。ブックを 2 回押すと新しいブックスクリーンで開く", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  const books = (await storedBooks(page.request)) as { id: string; title: string }[]
  const book = books[0]!
  const made = await aiPerform(page, {
    action: "@matomezu/base:folder-create",
    args: { title: "仕事", into: "library-home" },
  })
  expect(made).toMatchObject({ ok: true })
  expect(
    await aiPerform(page, { action: "@matomezu/base:entry-move", args: { entry: book.id, into: made.result.folder } }),
  ).toMatchObject({
    ok: true,
  })
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const path = page.getByRole("navigation", { name: "場所" })
  await expect(path.getByRole("button")).toHaveText(["書庫"])
  // 中身の一覧のフォルダを 2 回押すと中へ入る
  const home = page.getByRole("list", { name: "書庫 の中身" })
  await home.getByRole("button", { name: "仕事" }).click()
  await expect(home.getByRole("button", { name: "仕事" })).toHaveAttribute("aria-pressed", "true")
  await home.getByRole("button", { name: "仕事" }).dblclick()
  await expect(path.getByRole("button")).toHaveText(["書庫", "仕事"])
  const inside = page.getByRole("list", { name: "仕事 の中身" })
  await expect(inside.getByRole("button")).toHaveText([book.title])
  // ツリーでは、入ったフォルダが太字になり、開閉の印で中を出す
  await expect(tree.getByRole("button", { name: "仕事", exact: true })).toHaveAttribute("aria-current", "true")
  await tree.getByRole("button", { name: "仕事 の中を出す" }).click()
  await expect(tree.getByRole("button", { name: book.title, exact: true })).toBeVisible()
  // ブラウザの戻るで書庫ホームへ、進むでフォルダへ
  await page.goBack()
  await expect(path.getByRole("button")).toHaveText(["書庫"])
  await page.goForward()
  await expect(path.getByRole("button")).toHaveText(["書庫", "仕事"])
  // 読み直しても同じフォルダ
  await page.reload()
  await expect(path.getByRole("button")).toHaveText(["書庫", "仕事"])
  // ブックを 2 回押すと、新しいブックスクリーンで開く
  await page.getByRole("list", { name: "仕事 の中身" }).getByRole("button", { name: book.title }).dblclick()
  await expect.poll(() => urlCurrentScreen(page)).toBe(BOOK_SCREEN_DEF)
  await expect.poll(() => urlStages(page)[0]?.b).toBe(book.id)
})

test("ブックスクリーンが無い窓でも、書庫の「ブック新規作成」で開いているフォルダにブックを作れて、新しいブックスクリーンで開く", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  await page.getByRole("button", { name: "ブック新規作成" }).click()
  const dialog = page.getByRole("dialog", { name: "新しいブック" })
  await dialog.getByLabel("ブックの名前").fill("書庫から作ったブック")
  await page.keyboard.press("Enter")
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => urlCurrentScreen(page)).toBe(BOOK_SCREEN_DEF)
  await expect
    .poll(async () => ((await storedBooks(page.request)) as { title: string }[]).map(b => b.title))
    .toContain("書庫から作ったブック")
  // ゴミ箱を開いている間は、作るボタンを出さない
  await page.goBack()
  await page.getByRole("navigation", { name: "フォルダ" }).getByRole("button", { name: "ゴミ箱", exact: true }).click()
  await expect(page.getByRole("button", { name: "ブック新規作成" })).toHaveCount(0)
})

test("書庫の「フォルダ新規作成」で開いているフォルダにフォルダを作り、F2 で名前を変え、Enter で中へ入り、矢印で選ぶ行を動かし、Delete でゴミ箱に入れる", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  const name = page.getByRole("dialog").getByRole("textbox")
  await page.getByRole("button", { name: "フォルダ新規作成" }).click()
  await name.fill("キーの試しの所")
  await page.getByRole("dialog").getByRole("button", { name: "作成" }).click()
  const made = home.getByRole("button", { name: "キーの試しの所" })
  await expect(made).toBeVisible()
  // 同じ名前では作れず、訳が出る
  await page.getByRole("button", { name: "フォルダ新規作成" }).click()
  await name.fill("キーの試しの所")
  await page.getByRole("dialog").getByRole("button", { name: "作成" }).click()
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("同じ名前があります")
  await page.keyboard.press("Escape")

  // 選んで F2: 今の名前が入ったダイアログが出る
  await made.click()
  await page.keyboard.press("F2")
  await expect(name).toHaveValue("キーの試しの所")
  await name.fill("キーで変えた名前")
  await page.keyboard.press("Enter")
  const renamed = home.getByRole("button", { name: "キーで変えた名前" })
  await expect(renamed).toBeVisible()

  // Enter で中へ入る。「フォルダ新規作成」は、開いているフォルダに作る
  await renamed.click()
  await page.keyboard.press("Enter")
  const path = page.getByRole("navigation", { name: "場所" })
  await expect(path.getByRole("button")).toHaveText(["書庫", "キーで変えた名前"])
  const inside = page.getByRole("list", { name: "キーで変えた名前 の中身" })
  await page.getByRole("button", { name: "フォルダ新規作成" }).click()
  await name.fill("ブックの隣")
  await page.keyboard.press("Enter")
  await expect(inside.getByRole("button", { name: "ブックの隣" })).toBeVisible()

  // 矢印キーが中身の一覧とツリーに届く（動きの細かな所は library-commands.test.ts）
  await page.getByRole("button", { name: "フォルダ新規作成" }).click()
  await name.fill("ブックの隣 2")
  await page.keyboard.press("Enter")
  await inside.getByRole("button", { name: "ブックの隣", exact: true }).click()
  await page.keyboard.press("ArrowRight")
  await expect(inside.getByRole("button", { name: "ブックの隣 2" })).toHaveAttribute("aria-pressed", "true")
  await expect(inside.getByRole("button", { name: "ブックの隣 2" })).toBeFocused()
  // Tab で止まるのは、中身の一覧は選んでいる行、ツリーは今いる行だけ
  await expect(inside.locator("[data-library-row][tabindex='0']")).toHaveText(["ブックの隣 2"])
  await expect(
    page.getByRole("navigation", { name: "フォルダ" }).locator("[data-library-row][tabindex='0']"),
  ).toHaveText(["キーで変えた名前"])
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  await tree.getByRole("button", { name: "キーで変えた名前", exact: true }).click()
  await page.keyboard.press("ArrowRight")
  await expect(tree.getByRole("button", { name: "ブックの隣", exact: true })).toBeVisible()

  // Delete でゴミ箱に入れ、Ctrl+Z で戻る
  await inside.getByRole("button", { name: "ブックの隣", exact: true }).click()
  await page.keyboard.press("Delete")
  await expect(inside.getByRole("button", { name: "ブックの隣", exact: true })).toHaveCount(0)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(inside.getByRole("button", { name: "ブックの隣", exact: true })).toBeVisible()

  // 何も無い所を押すと、選んでいる行が外れ、Delete は何もしない
  await inside.getByRole("button", { name: "ブックの隣", exact: true }).click()
  await inside.click({ position: { x: 400, y: 300 } })
  await expect(inside.locator("[aria-pressed=true]")).toHaveCount(0)
  await page.keyboard.press("Delete")
  await expect(inside.locator("[data-library-row]")).toHaveCount(2)
})

test("書庫の中身の一覧の上下の矢印は、描いた段の真上・真下の行を選ぶ。窓の幅が変わると段の列の数を測り直す", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  const rows = home.locator("[data-library-row]")
  // 最初の行の真下に描かれている行（同じ左の位置で、次の段）の名前
  const below = () =>
    home.evaluate(list => {
      const items = [...list.querySelectorAll<HTMLElement>("[data-library-row]")]
      const first = items[0]
      return items.find(i => i.offsetTop > (first?.offsetTop ?? 0) && i.offsetLeft === first?.offsetLeft)?.textContent
    })
  for (const width of [1280, 700]) {
    await page.setViewportSize({ width, height: 800 })
    const name = await below()
    expect(name).toBeTruthy()
    await rows.first().click()
    await page.keyboard.press("ArrowDown")
    await expect(home.locator("[aria-pressed=true]")).toHaveText(name as string)
    await page.keyboard.press("ArrowUp")
    await expect(rows.first()).toHaveAttribute("aria-pressed", "true")
  }
})

test("書庫のツリー・中身の一覧の行の外（余白）を押したあとも矢印は効き、移った行に焦点が戻る。余白を押した直後の Delete は何もしない", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const home = page.getByRole("list", { name: "書庫 の中身" })
  const treeRows = tree.locator("[data-library-row]")
  const names = await treeRows.allTextContents()
  // ツリー: 中身の一覧に中身を出しているフォルダは、枠で囲う
  await treeRows.nth(1).click()
  await expect(tree.locator("[aria-current=true]")).toHaveText(names[1] as string)
  await expect(tree.locator("[aria-current=true]")).toHaveCSS("outline-style", "solid")
  const box = (await tree.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 10)
  await expect(tree).toBeFocused()
  await page.keyboard.press("Delete")
  await expect(treeRows).toHaveCount(names.length)
  await page.keyboard.press("ArrowUp")
  await expect(tree.locator("[aria-current=true]")).toHaveText(names[0] as string)
  await expect(treeRows.first()).toBeFocused()
  // 中身の一覧: 余白を押すと選びが外れ、矢印で最初の行を選ぶ
  const rows = home.locator("[data-library-row]")
  const count = await rows.count()
  await rows.nth(1).click()
  const pane = (await home.boundingBox())!
  await page.mouse.click(pane.x + pane.width - 30, pane.y + pane.height - 10)
  await expect(home.locator("[aria-pressed=true]")).toHaveCount(0)
  await expect(home).toBeFocused()
  await page.keyboard.press("Delete")
  await expect(rows).toHaveCount(count)
  await page.keyboard.press("ArrowRight")
  await expect(rows.first()).toHaveAttribute("aria-pressed", "true")
  await expect(rows.first()).toBeFocused()
})
