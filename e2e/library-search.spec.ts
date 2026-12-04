// 書庫の検索: 名前に言葉を含む物を中身の一覧に並べ、結果を押すとツリーのその行へ移る

import { expect, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { openLibraryScreen } from "./helpers/library"
import { BOOK_SCREEN_DEF, urlCurrentScreen } from "./helpers/url"

test("書庫の検索は、名前に言葉を含む物を中身の一覧に並べる。行を押すとツリーのその行へ移り、Enter で開く。結果の枠の何も無い所を押すと結果の選んだ行が外れる。入力Formを空にすると元の表示に戻る", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  const made = await aiPerform(page, {
    action: "@matomezu/base:folder-create",
    args: { title: "検索の試しの所", into: "library-home" },
  })
  const folder = (made.result as { folder: string }).folder
  expect(
    await aiPerform(page, { action: "@matomezu/base:book-create", args: { title: "検索の試しの帳面", into: folder } }),
  ).toMatchObject({
    ok: true,
  })
  await openLibraryScreen(page)
  const field = page.getByRole("textbox", { name: "名前で検索" })
  const found = page.getByRole("list", { name: "見つかった物" })
  // 検索の見出し（流れる知らせも status なので、見出しの文で選ぶ）
  const head = page.getByRole("status").filter({ hasText: "を含む名前" })
  await field.fill("検索の試し")
  await page.keyboard.press("Enter")
  await expect(head).toHaveText("「検索の試し」を含む名前: 2 件")
  await expect(found.getByRole("button")).toHaveText([/検索の試しの所/, /検索の試しの帳面.*検索の試しの所/])
  // 行を押すと、ツリーのその行が出て、今いる行になる
  await found.getByRole("button", { name: /検索の試しの帳面/ }).click()
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  await expect(tree.getByRole("button", { name: "検索の試しの帳面", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  )
  await expect(found.getByRole("button", { name: /検索の試しの帳面/ })).toHaveAttribute("aria-pressed", "true")
  // 結果の枠の何も無い所を押すと、結果の選んだ行だけが外れる（ツリーの今いる行はそのまま）
  await head.click()
  await expect(found.locator('[aria-pressed="true"]')).toHaveCount(0)
  await expect(tree.getByRole("button", { name: "検索の試しの帳面", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  )
  // 見つからない言葉
  await field.fill("どこにも無い名前")
  await page.getByRole("button", { name: "検索", exact: true }).click()
  await expect(head).toHaveText("「どこにも無い名前」を含む名前はありません")
  // 入力Formを空にすると、元の表示（開いているフォルダの中身）に戻る
  await field.fill("")
  await expect(found).toHaveCount(0)
  await expect(page.getByRole("navigation", { name: "場所" }).getByRole("button")).toHaveText([
    "書庫",
    "検索の試しの所",
    "検索の試しの帳面",
  ])
  // 結果のフォルダを 2 回押すと、検索をやめて、中身の一覧にそのフォルダの中身を出す（入力Formも空になる）
  await field.fill("検索の試し")
  await page.keyboard.press("Enter")
  await found.getByRole("button", { name: /^検索の試しの所/ }).dblclick()
  await expect(found).toHaveCount(0)
  await expect(field).toHaveValue("")
  await expect(page.getByRole("list", { name: "検索の試しの所 の中身" }).getByRole("button")).toHaveText([
    /検索の試しの帳面/,
  ])
  // 検索し直して、ツリーのフォルダの行を押しても、検索をやめてその中身を出す
  await field.fill("検索の試し")
  await page.keyboard.press("Enter")
  await expect(head).toHaveText("「検索の試し」を含む名前: 2 件")
  await tree.getByRole("button", { name: "書庫", exact: true }).click()
  await expect(found).toHaveCount(0)
  await expect(field).toHaveValue("")
  // 選んだ行の Enter で開く（2 回押すのと同じ）
  await field.fill("検索の試しの帳面")
  await page.keyboard.press("Enter")
  await found.getByRole("button", { name: /検索の試しの帳面/ }).click()
  await page.keyboard.press("Enter")
  await expect.poll(() => urlCurrentScreen(page)).toBe(BOOK_SCREEN_DEF)
})

test("書庫の検索の結果を押すと、ツリーがはみ出していても、その行が見える所までツリーを送る。同じ行を押し直しても送り直す", async ({
  page,
}) => {
  await page.goto("/")
  await page.bringToFront()
  // ツリーの高さを超える数のフォルダを作り、最後のフォルダの中にブックを置く
  let last = ""
  for (let i = 0; i < 40; i++) {
    const made = await aiPerform(page, {
      action: "@matomezu/base:folder-create",
      args: { title: `送りの試し ${i}`, into: "library-home" },
    })
    last = (made.result as { folder: string }).folder
  }
  await aiPerform(page, { action: "@matomezu/base:book-create", args: { title: "一番下の帳面", into: last } })
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const row = tree.getByRole("button", { name: "一番下の帳面", exact: true })
  await page.getByRole("textbox", { name: "名前で検索" }).fill("一番下の帳面")
  await page.keyboard.press("Enter")
  const result = page.getByRole("list", { name: "見つかった物" }).getByRole("button", { name: /一番下の帳面/ })
  await result.click()
  await expect(row).toHaveAttribute("aria-current", "true")
  await expect(row).toBeInViewport()
  // ツリーを上の端まで動かしてから同じ行をもう一度押しても、その行まで送り直す
  await tree.evaluate(e => {
    e.scrollTop = 0
  })
  await expect(row).not.toBeInViewport()
  await result.click()
  await expect(row).toBeInViewport()
})
