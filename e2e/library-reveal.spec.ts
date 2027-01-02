// 書庫の「ツリーで追う」（検索の入力の横の ⇄ のボタン。既定は入っている）: 入っている間は、ブックスクリーン（上下に並んだ物、無ければいちばん最近カレントにした物）で
// 開いている物の行と、書庫で選んだ行（選んでいなければ、開いているフォルダの行）まで、ツリーを開き足す（中を出せる行なら、その中も。ほかのフォルダは開いたまま。中身の一覧は動かさない）。切ると追わない

import { expect, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { afterFrames } from "./helpers/frames"
import { openLibraryScreen } from "./helpers/library"
import { stillBox } from "./helpers/motion"
import { menuOf } from "./helpers/stage-menu"
import {
  BOOK_SCREEN_DEF,
  bookScreen,
  CONTROL_CENTER_SCREEN_DEF,
  CONTROL_CENTER_URL,
  controlCenterScreen,
  openFirstBook,
  placeUrl,
  stagesUrl,
  urlCurrentScreen,
  urlPlace,
} from "./helpers/url"

const FOLLOW = "ツリーで追う"

test("既定で追い、ブックスクリーンで開いているページの行までツリーを開く。切って入れ直すと追い直し、ほかに開いていたフォルダは開いたまま", async ({
  page,
}) => {
  await openFirstBook(page)
  await page.bringToFront()
  // 最初のブック b1 を、フォルダ「示しの所」へ移しておく（ツリーではまだ閉じている）
  const made = await aiPerform(page, {
    action: "@matomezu/base:folder-create",
    args: { title: "示しの所", into: "library-home" },
  })
  const folder = (made.result as { folder: string }).folder
  expect(
    await aiPerform(page, { action: "@matomezu/base:entry-move", args: { entry: "b1", into: folder } }),
  ).toMatchObject({ ok: true })
  // 下の行の置き場所の表示から、ブックスクリーンの下に書庫を出す
  await page.getByRole("button", { name: "置き場所: 示しの所" }).click()
  await stillBox(page.getByRole("navigation", { name: "フォルダ" }))
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const row = (id: string) => tree.locator(`[data-library-row="${id}"]`)
  const follow = page.getByRole("button", { name: FOLLOW })
  // 入っていて、開いているページ p1 まで（書庫 → 示しの所 → b1）のツリーを開く
  await expect(follow).toHaveAttribute("aria-pressed", "true")
  await expect(row("p1")).toBeVisible()

  // 切って、ほかのブック b2 の中を出し、b1 を閉じる
  await follow.click()
  await expect(follow).toHaveAttribute("aria-pressed", "false")
  await row("b2").locator("xpath=preceding-sibling::button[1]").click()
  await expect(row("b2-p1")).toBeVisible()
  await row("b1").locator("xpath=preceding-sibling::button[1]").click()
  await expect(row("p1")).toHaveCount(0)
  // 入れ直すと、開いているページ p1 まで開き直す。b2 は開いたまま
  await follow.click()
  await expect(row("p1")).toBeVisible()
  await expect(row("b2-p1")).toBeVisible()
})

test("追う間は、中身の一覧で選んだブックの中もツリーに出す。切っていれば出さない", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const row = (id: string) => tree.locator(`[data-library-row="${id}"]`)
  const home = page.getByRole("list", { name: "書庫 の中身" })
  const follow = page.getByRole("button", { name: FOLLOW })

  await follow.click()
  await expect(follow).toHaveAttribute("aria-pressed", "false")
  await home.locator('[data-library-row="b2"]').click()
  await expect(row("b2-p1")).toHaveCount(0)

  await follow.click()
  await expect(follow).toHaveAttribute("aria-pressed", "true")
  await home.locator('[data-library-row="b1"]').click()
  await expect(row("p1")).toBeVisible()
})

test("窓いっぱいの書庫では、いちばん最近カレントにしたブックスクリーンで開いているページの行を追う", async ({
  page,
}) => {
  // ブック b1 を開いたブックスクリーン c2 のあとでコントロールセンター c1 をカレントにし、「書庫」のボタンで書庫の画面を窓いっぱいに出す（ブックスクリーンは並べない）
  await page.goto(placeUrl([controlCenterScreen, bookScreen([{ book: "b1" }])], ["c2", "c1"]))
  await page.bringToFront()
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  await expect(tree.locator('[data-library-row="p1"]')).toBeVisible()
})

test("追う間は、中身の一覧でページを選んだときも、戻るで前のフォルダへ移ったときも、そこまでの閉じたツリーを開く。閉じただけでは開き直さず、入れ直すと開く", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  await page.bringToFront()
  const made = await aiPerform(page, {
    action: "@matomezu/base:folder-create",
    args: { title: "閉じる所", into: "library-home" },
  })
  const folder = (made.result as { folder: string }).folder
  expect(
    await aiPerform(page, { action: "@matomezu/base:entry-move", args: { entry: "b1", into: folder } }),
  ).toMatchObject({ ok: true })
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  // AI の口が答えるフォルダの id は先頭の 8 字なので、前方一致で探す
  const row = (id: string) => tree.locator(`[data-library-row^="${id}"]`)
  const book = tree.locator('[data-library-row="b1"]')
  const fold = row(folder).locator("xpath=preceding-sibling::button[1]")
  const opensPage = tree.locator('[data-library-row="p1"]')
  const contents = page.locator("[data-library-contents]")
  const follow = page.getByRole("button", { name: FOLLOW })
  await row(folder).click()
  await book.click()
  await expect(opensPage).toBeVisible()

  // ブック b1 の中身を出したまま、ツリーのフォルダを閉じる。閉じたままで、すぐ開き直さない
  await fold.click()
  await expect(book).toHaveCount(0)
  // 中身の一覧でページを選ぶと、そのページの行まで開く
  await contents.locator('[data-library-row="p1"]').click()
  await expect(opensPage).toBeInViewport()

  // もう一度閉じて、⇄ を切って入れ直すと、選んでいるページの行まで開く
  await fold.click()
  await expect(book).toHaveCount(0)
  await follow.click()
  await expect(follow).toHaveAttribute("aria-pressed", "false")
  await expect(book).toHaveCount(0)
  await follow.click()
  await expect(opensPage).toBeInViewport()

  // 道は開いたまま、行がスクロールで隠れているときも、入れ直すと見える所まで送る
  await page.setViewportSize({ width: 1280, height: 500 })
  await row("library-home").scrollIntoViewIfNeeded()
  await expect(opensPage).not.toBeInViewport()
  await follow.click()
  await expect(follow).toHaveAttribute("aria-pressed", "false")
  await follow.click()
  await expect(opensPage).toBeInViewport()

  // ほかのフォルダへ移ってからツリーを閉じ、ブラウザの戻るで b1 へ戻ると、b1 の行まで開く
  await row("library-home").click()
  await fold.click()
  await expect(book).toHaveCount(0)
  await page.goBack()
  await expect(contents.locator('[data-library-row="p1"]')).toBeVisible()
  await expect(book).toBeInViewport()
})

test("システムフォルダの中のブックを出したまま読み直すと、そのブックの行までツリーが開いていて、中身の一覧でページを選ぶと、そのページの行まで開く", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  await page.bringToFront()
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const documents = tree.locator("[data-library-row]", { hasText: "ドキュメント" })
  const into = await documents.getAttribute("data-library-row")
  expect(await aiPerform(page, { action: "@matomezu/base:entry-move", args: { entry: "b1", into } })).toMatchObject({
    ok: true,
  })
  const book = tree.locator('[data-library-row="b1"]')
  const opensPage = tree.locator('[data-library-row="p1"]')
  const listed = page.locator('[data-library-contents] [data-library-row="p1"]')
  await documents.click()
  await book.click()
  await expect(listed).toBeVisible()

  await page.reload()
  await expect(listed).toBeVisible()
  await expect(book).toBeInViewport()
  await expect(opensPage).toHaveCount(0)
  await listed.click()
  await expect(opensPage).toBeInViewport()
})

test("ツリーで閉じたフォルダは、別のブックを開いて書庫に戻っても閉じたまま。新しく開いたブックの行までは開く", async ({
  page,
}) => {
  await page.goto(CONTROL_CENTER_URL)
  await page.bringToFront()
  const made = await aiPerform(page, {
    action: "@matomezu/base:folder-create",
    args: { title: "閉じる所", into: "library-home" },
  })
  const folder = (made.result as { folder: string }).folder
  expect(
    await aiPerform(page, { action: "@matomezu/base:entry-move", args: { entry: "b1", into: folder } }),
  ).toMatchObject({ ok: true })
  // ブック b1 を開いたブックスクリーン c2 を後ろに残し、コントロールセンター c1 をカレントにする
  await page.goto(placeUrl([controlCenterScreen, bookScreen([{ book: "b1" }])], ["c2", "c1"]))
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  // AI の口が答えるフォルダの id は先頭の 8 字なので、前方一致で探す
  const folderFold = tree.locator(`[data-library-row^="${folder}"]`).locator("xpath=preceding-sibling::button[1]")
  const listed = page.locator('[data-library-contents] [data-library-row="b2"]')
  const book = tree.locator('[data-library-row="b1"]')
  const otherPage = tree.locator('[data-library-row="b2-p1"]')
  const openOther = async () => {
    await listed.dblclick()
    await expect.poll(() => urlCurrentScreen(page)).not.toBe(CONTROL_CENTER_SCREEN_DEF)
    await expect(tree).toHaveCount(0)
  }
  const backToLibrary = async () => {
    await expect.poll(() => urlCurrentScreen(page)).toBe(CONTROL_CENTER_SCREEN_DEF)
    await stillBox(tree)
  }
  // ブックスクリーンを開いたまま、フッタメニューでコントロールセンターへ戻る
  const leaveOpen = async () => {
    const trigger = page.locator("[data-book-name]").filter({ visible: true }).locator('button[aria-haspopup="menu"]')
    await trigger.focus()
    await page.keyboard.press("Enter")
    await menuOf(trigger).getByRole("button", { name: "コントロールセンター" }).click()
    await backToLibrary()
  }

  await expect(tree.locator('[data-library-row="p1"]')).toBeVisible()
  await folderFold.click()
  await expect(book).toHaveCount(0)

  // b2 を開いて閉じ、書庫に戻っても、後ろで b1 を開いたままの「閉じる所」は閉じたまま
  await openOther()
  await page.getByRole("button", { name: "スクリーンを閉じる" }).filter({ visible: true }).first().click()
  await backToLibrary()
  await expect(book).toHaveCount(0)

  // 一覧で選んだままの b2 をツリーで閉じてから、新しく開いて書庫に戻ると、b2 の中が出る（選んでいる行は変わらないので、開いた物を追って開く）
  await tree.locator('[data-library-row="b2"]').locator("xpath=preceding-sibling::button[1]").click()
  await expect(otherPage).toHaveCount(0)
  await openOther()
  await leaveOpen()
  await expect(otherPage).toBeVisible()
  await expect(book).toHaveCount(0)
})

test("左右のステージを切り替えて前に追った物へ戻っても、閉じたフォルダは開き直さない", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  await page.bringToFront()
  const made = await aiPerform(page, {
    action: "@matomezu/base:folder-create",
    args: { title: "閉じる所", into: "library-home" },
  })
  const folder = (made.result as { folder: string }).folder
  expect(
    await aiPerform(page, { action: "@matomezu/base:entry-move", args: { entry: "b1", into: folder } }),
  ).toMatchObject({ ok: true })
  await page.goto(
    stagesUrl(
      [
        { book: "b1", page: "p1" },
        { book: "b2", page: "b2-p1" },
      ],
      0,
    ),
  )
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const row = (id: string) => tree.locator(`[data-library-row="${id}"]`)
  const fold = tree.locator(`[data-library-row^="${folder}"]`).locator("xpath=preceding-sibling::button[1]")
  const current = () => urlPlace(page)?.s.find(s => s.g)?.g?.c
  // ブックスクリーンのステージ i のフッタメニューから、コントロールセンターへ戻る
  const toLibrary = async (i: number) => {
    const trigger = page
      .locator("[data-book-name]")
      .filter({ visible: true })
      .nth(i)
      .locator('button[aria-haspopup="menu"]')
    await trigger.focus()
    await page.keyboard.press("Enter")
    await menuOf(trigger).getByRole("button", { name: "コントロールセンター" }).click()
    await expect.poll(() => urlCurrentScreen(page)).toBe(CONTROL_CENTER_SCREEN_DEF)
  }
  // ステージの切り替えはブックスクリーンでするので、いったん書庫を離れる。ブラウザの戻るでブックスクリーンへ戻り、ステージ i を押してカレントにしてから、書庫へ戻る
  const switchTo = async (i: number) => {
    for (let n = 0; n < 4 && urlCurrentScreen(page) !== BOOK_SCREEN_DEF; n++) {
      await page.goBack()
      await afterFrames(page)
    }
    await expect.poll(() => urlCurrentScreen(page)).toBe(BOOK_SCREEN_DEF)
    const paper = page
      .getByRole("region", { name: "ステージ" })
      .filter({ visible: true })
      .nth(i)
      .getByRole("img", { name: "紙" })
    await stillBox(paper)
    await paper.click({ position: { x: 4, y: 4 }, force: true })
    await expect.poll(current).toBe(i)
    await toLibrary(i)
    if (!(await tree.isVisible())) await openLibraryScreen(page)
    await stillBox(tree)
    expect(current()).toBe(i)
    // 開き直さない事を見るので、追う動きが走る間を待つ
    await afterFrames(page)
  }
  await toLibrary(0)
  await openLibraryScreen(page)
  await expect(row("p1")).toBeVisible()
  await switchTo(1)
  await expect(row("b2-p1")).toBeVisible()
  await fold.click()
  await expect(row("b1")).toHaveCount(0)
  await switchTo(0)
  await expect(row("b1")).toHaveCount(0)
  await switchTo(1)
  await expect(row("b1")).toHaveCount(0)
})

test("ブックスクリーンを切り替えて前に追った物へ戻っても、閉じたフォルダは開き直さない", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  await page.bringToFront()
  const made = await aiPerform(page, {
    action: "@matomezu/base:folder-create",
    args: { title: "閉じる所", into: "library-home" },
  })
  const folder = (made.result as { folder: string }).folder
  expect(
    await aiPerform(page, { action: "@matomezu/base:entry-move", args: { entry: "b1", into: folder } }),
  ).toMatchObject({ ok: true })
  // b1 を開いた c2 と、b2 を開いた c4 を後ろに置き、コントロールセンター c1 をカレントにする（いちばん最近のブックスクリーンは c2）
  const second = { ...bookScreen([{ book: "b2", page: "b2-p1" }]), i: "c4" }
  await page.goto(placeUrl([controlCenterScreen, bookScreen([{ book: "b1", page: "p1" }]), second], ["c4", "c2", "c1"]))
  await openLibraryScreen(page)
  const tree = page.getByRole("navigation", { name: "フォルダ" })
  const row = (id: string) => tree.locator(`[data-library-row="${id}"]`)
  const fold = tree.locator(`[data-library-row^="${folder}"]`).locator("xpath=preceding-sibling::button[1]")
  // ブックスクリーン id をカレントにしてから、コントロールセンターをカレントにする。ブラウザの戻る・進むと同じく、URL の場所を当てはめる
  const switchTo = async (id: string) => {
    for (const screen of [id, "c1"]) {
      await page.evaluate(last => {
        const url = new URL(location.href)
        const place = JSON.parse(url.searchParams.get("sc") ?? "null") as { o: string[] }
        place.o = [...place.o.filter(x => x !== last), last]
        url.searchParams.set("sc", JSON.stringify(place))
        history.pushState(null, "", url)
        dispatchEvent(new PopStateEvent("popstate"))
      }, screen)
      await expect.poll(() => urlPlace(page)?.o.at(-1)).toBe(screen)
      await afterFrames(page)
    }
    await stillBox(tree)
  }

  await expect(row("p1")).toBeVisible()
  await switchTo("c4")
  await expect(row("b2-p1")).toBeVisible()
  await fold.click()
  await expect(row("b1")).toHaveCount(0)
  await switchTo("c2")
  await expect(row("b1")).toHaveCount(0)
  await switchTo("c4")
  await expect(row("b1")).toHaveCount(0)
})
