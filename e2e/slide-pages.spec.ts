// スライドのバインダのページ一覧（ステージの左の縦の列）: サムネイルを並べ、押して開く・ドラッグで並べ替え・右クリックで ここに追加・複製・削除（確認つき）。ページタブには、バインダが 1 つのタブで出る
import { drawingPage, SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, test } from "./fixtures"
import { openLibraryScreen } from "./helpers/library"
import { openFirstBook } from "./helpers/url"

const page3 = (id: string, title: string) =>
  withSlide(testPage(SLIDE, id, { title, paper: "@matomezu/base:ratio-16x9" }), [
    {
      id: `${id}-t`,
      x: 80,
      y: 60,
      item: "@matomezu/slide:slide-text",
      w: 500,
      h: 80,
      props: { text: `${title}の文字`, fontSize: 48 },
    },
  ])

test.use({
  books: [
    testBook("b1", "スライド", [
      testBinder("b1-slides", "スライド", SLIDE, page3("p1", "一枚目"), page3("p2", "二枚目"), page3("p3", "三枚目")),
    ]),
  ],
})

test("ページ一覧はサムネイルを縦に並べ、ページタブにはバインダが 1 つのタブで出る。押したページが開く", async ({
  page,
}) => {
  await openFirstBook(page)
  const list = page.locator("[data-page-list]")
  await expect(list).toBeVisible()
  await expect(page.getByRole("tab")).toHaveText(["スライド"])
  const pages = list.locator("[data-page]")
  await expect(pages).toHaveCount(3)
  await expect(pages.nth(0).locator("button")).toHaveAttribute("aria-current", "page")
  await expect(pages.nth(1)).toContainText("二枚目の文字") // サムネイルに中身が描かれる
  await pages.nth(1).locator("button").click()
  await expect(pages.nth(1).locator("button")).toHaveAttribute("aria-current", "page")
  await expect(page.locator('[data-item="p2-t"]').first()).toBeVisible()
})

test("サムネイルをドラッグして並べ替える", async ({ page }) => {
  await openFirstBook(page)
  const pages = page.locator("[data-page-list] [data-page]")
  await expect(pages).toHaveCount(3)
  const from = (await pages.nth(0).boundingBox())!
  const to = (await pages.nth(2).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height - 2, { steps: 8 })
  await page.mouse.up()
  await expect(pages.nth(2).locator("button")).toHaveAttribute("aria-label", "一枚目")
  await expect(pages.nth(0).locator("button")).toHaveAttribute("aria-label", "二枚目")
})

test("右クリックで、ここに追加・複製・削除ができる（削除は確認つき）", async ({ page }) => {
  await openFirstBook(page)
  const pages = page.locator("[data-page-list] [data-page]")
  await pages.nth(0).locator("button").click({ button: "right" })
  await page.getByRole("menuitem", { name: "ここに追加" }).click()
  await expect(pages).toHaveCount(4)
  await expect(pages.nth(1).locator("button")).toHaveAttribute("aria-label", "（無題）")
  await pages.nth(0).locator("button").click({ button: "right" })
  await page.getByRole("menuitem", { name: "複製" }).click()
  await expect(pages).toHaveCount(5)
  await expect(pages.nth(1)).toContainText("一枚目の文字")
  await pages.nth(1).locator("button").click({ button: "right" })
  await page.getByRole("menuitem", { name: "削除…" }).click()
  const dialog = page.getByRole("dialog", { name: "ページを削除" })
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "削除" }).click()
  await expect(pages).toHaveCount(4)
})

test.describe("ロック中のページ", () => {
  test.use({
    books: [
      testBook("b1", "スライド", [
        testBinder("b1-slides", "スライド", SLIDE, page3("p1", "一枚目"), { ...page3("p2", "二枚目"), locked: true }),
      ]),
    ],
  })

  test("ロック中のページには鍵の印が付き、右クリックの削除は灰色になる（複製は押せる）", async ({ page }) => {
    await openFirstBook(page)
    const pages = page.locator("[data-page-list] [data-page]")
    await expect(pages.nth(1).getByRole("img", { name: "ロック中" })).toBeVisible()
    await expect(pages.nth(0).getByRole("img", { name: "ロック中" })).toHaveCount(0)
    await pages.nth(1).locator("button").click({ button: "right" })
    await expect(page.getByRole("menuitem", { name: "複製" })).toBeEnabled()
    await expect(page.getByRole("menuitem", { name: "削除…" })).toBeDisabled()
    await page.keyboard.press("Escape")
    await pages.nth(0).locator("button").click({ button: "right" })
    await expect(page.getByRole("menuitem", { name: "複製" })).toBeEnabled()
    await expect(page.getByRole("menuitem", { name: "削除…" })).toBeEnabled()
  })
})

test.describe("空のバインダ", () => {
  test.use({
    books: [
      {
        id: "b1",
        title: "スライド",
        lineup: [{ kind: "binder", id: "f1", title: "スライド", pageType: "@matomezu/slide-page:slide", lineup: [] }],
      },
    ],
  })

  test("ページ一覧の＋で、ダイアログ無しで「（無題）」のページを足せる", async ({ page }) => {
    await openFirstBook(page)
    const pages = page.locator("[data-page-list] [data-page]")
    await expect(pages).toHaveCount(0)
    await page.getByRole("navigation", { name: "ページ一覧" }).getByRole("button", { name: "ページを足す" }).click()
    await expect(pages).toHaveCount(1)
    await expect(pages.nth(0).locator("button")).toHaveAttribute("aria-label", "（無題）")
  })
})

test("スライドのタブの右クリックの「設定…」で紙のサイズを変えると、全部のサムネイルの形が変わる。「削除…」で確かめてから、スライドごと消える", async ({
  page,
}) => {
  await openFirstBook(page)
  const thumbs = page.locator("[data-page-list] [data-page] button")
  await expect(thumbs).toHaveCount(3)
  const ratios = () =>
    thumbs.evaluateAll(els =>
      els.map(el => {
        const r = el.getBoundingClientRect()
        return Math.round((r.height / r.width) * 100)
      }),
    )
  const before = await ratios()
  expect(new Set(before).size).toBe(1)
  const tab = page.getByRole("tab", { name: "スライド" })
  await tab.click({ button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "設定…" }).click()
  const dialog = page.getByRole("dialog", { name: "バインダの設定" })
  await dialog.getByLabel("紙のサイズ").selectOption("@matomezu/base:a4")
  await dialog.getByRole("button", { name: "閉じる" }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(async () => (await ratios()).every(r => r !== before[0])).toBe(true)
  expect(new Set(await ratios()).size).toBe(1)

  await tab.click({ button: "right" })
  await page.getByRole("menu").getByRole("menuitem", { name: "削除…" }).click()
  const confirm = page.getByRole("dialog", { name: "スライドを削除" })
  await expect(confirm).toContainText("スライドと中のページが消えます")
  await confirm.getByRole("button", { name: "削除" }).click()
  await expect(page.getByRole("tab")).toHaveCount(0)
})

test.describe("開いたときの見え方", () => {
  test.use({
    books: [
      testBook("b2", "図とスライド", [
        drawingPage("d1"),
        testBinder("b2-slides", "スライド", SLIDE, page3("q1", "一枚目"), page3("q2", "二枚目")),
      ]),
    ],
  })

  test("スライドを開くと、ページ一覧を除いた幅に紙の幅が入る倍率で、左右の真ん中に出る。次のスライドも切れない", async ({
    page,
  }) => {
    await openFirstBook(page)
    await page.getByRole("tab", { name: "スライド" }).click()
    await expect(page.locator("[data-page-list]")).toBeVisible()
    const stage = page.locator("section[data-tool]").first()
    const sheet = stage.getByRole("img", { name: "紙" })
    // 紙の左右の空き（ステージの左から・右から）
    const gaps = async () => {
      const s = (await stage.boundingBox())!
      const p = (await sheet.boundingBox())!
      return { left: Math.round(p.x - s.x), right: Math.round(s.x + s.width - (p.x + p.width)), width: p.width }
    }
    const centered = async () => {
      const g = await gaps()
      return g.left > 0 && g.right > 0 && Math.abs(g.left - g.right) <= 1 && g.width < 1280
    }
    await expect.poll(centered).toBe(true)
    await page.locator("[data-page-list] [data-page]").nth(1).locator("button").click()
    await expect(page.locator('[data-item="q2-t"]').first()).toBeVisible()
    await expect.poll(centered).toBe(true)
  })
})

test.describe("ほかのページから戻ったとき", () => {
  test.use({
    books: [
      testBook("b1", "スライド", [
        testPage("@matomezu/drawing:drawing", "d1", { title: "図" }),
        testBinder("b1-slides", "スライド", SLIDE, page3("p1", "一枚目"), page3("p2", "二枚目"), page3("p3", "三枚目")),
      ]),
    ],
  })

  test("スライドのタブへ戻ると、最後に開いていたスライドが開く", async ({ page }) => {
    await openFirstBook(page)
    await page.getByRole("tab", { name: "スライド" }).click()
    const pages = page.locator("[data-page-list] [data-page]")
    await pages.nth(2).locator("button").click()
    await expect(page.locator('[data-item="p3-t"]').first()).toBeVisible()
    await page.getByRole("tab", { name: "図" }).click()
    await expect(page.locator("[data-page-list]")).toHaveCount(0)
    await page.getByRole("tab", { name: "スライド" }).click()
    await expect(pages.nth(2).locator("button")).toHaveAttribute("aria-current", "page")
    await expect(page.locator('[data-item="p3-t"]').first()).toBeVisible()
  })
})

test.describe("書庫から開いたときの見え方", () => {
  test.use({
    books: [
      testBook("b3", "スライドと図", [
        testBinder("b3-slides", "スライド", SLIDE, page3("r1", "一枚目"), page3("r2", "二枚目")),
        drawingPage("d3"),
      ]),
    ],
  })

  test("書庫から開いてそのままスライドが出ても、中身が届いたあとのページ一覧を除いた幅で、紙が左右の真ん中に収まる", async ({
    page,
  }) => {
    await page.goto("/")
    await openLibraryScreen(page)
    await page.getByRole("list", { name: "書庫 の中身" }).getByRole("button", { name: "スライドと図" }).dblclick()
    await expect(page.locator("[data-page-list]")).toBeVisible()
    const stage = page.locator("section[data-tool]").first()
    const sheet = stage.getByRole("img", { name: "紙" })
    const centered = async () => {
      const s = (await stage.boundingBox())!
      const p = (await sheet.boundingBox())!
      const [left, right] = [Math.round(p.x - s.x), Math.round(s.x + s.width - (p.x + p.width))]
      return left > 0 && right > 0 && Math.abs(left - right) <= 1
    }
    await expect.poll(centered).toBe(true)
  })
})

test.describe("ホイールでページをめくる", () => {
  test.use({
    books: [
      testBook("b4", "ホイールスライド", [
        testBinder("b4-slides", "スライド", SLIDE, page3("w1", "一枚目"), page3("w2", "二枚目"), page3("w3", "三枚目")),
      ]),
    ],
  })

  test("縦のホイールで前後のスライドへ移り、一続きの回しでは 1 枚だけ。横の回しでは移らない", async ({ page }) => {
    await page.clock.install()
    await openFirstBook(page)
    const pages = page.locator("[data-page-list] [data-page]")
    await expect(pages).toHaveCount(3)
    const stage = page.locator("section[data-tool]").first()
    const box = (await stage.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)

    // 負荷で連続した回しの間が開かないように、別の回しを始めるときだけ時計を進める
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000)

    // 横の回しでは移らない
    await page.mouse.wheel(120, 0)
    await expect(pages.nth(0).locator("button")).toHaveAttribute("aria-current", "page")

    // 間を置いてから下へ回すと二枚目へ（直後の続きの回しでは三枚目へ飛ばない）
    await page.clock.fastForward(400)
    await page.mouse.wheel(0, 120)
    await expect(pages.nth(1).locator("button")).toHaveAttribute("aria-current", "page")
    await page.mouse.wheel(0, 120)
    await expect(pages.nth(1).locator("button")).toHaveAttribute("aria-current", "page")

    // 間を置いて下へ回すと三枚目へ、さらに回しても末尾で止まる
    await page.clock.fastForward(400)
    await page.mouse.wheel(0, 120)
    await expect(pages.nth(2).locator("button")).toHaveAttribute("aria-current", "page")
    await page.clock.fastForward(400)
    await page.mouse.wheel(0, 120)
    await expect(pages.nth(2).locator("button")).toHaveAttribute("aria-current", "page")

    // 上へ回すと二枚目へ戻る
    await page.clock.fastForward(400)
    await page.mouse.wheel(0, -120)
    await expect(pages.nth(1).locator("button")).toHaveAttribute("aria-current", "page")
  })

  test("拡大して紙が縦にはみ出ているときは、端まで紙をずらした次の回しでめくる", async ({ page }) => {
    await page.clock.install()
    await openFirstBook(page)
    const pages = page.locator("[data-page-list] [data-page]")
    const stage = page.locator("section[data-tool]").first()
    const sheet = stage.getByRole("img", { name: "紙" })
    const box = (await stage.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)

    // 紙の高さがステージより大きくなるまで Ctrl+ホイールで拡大する
    await page.keyboard.down("Control")
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -120)
    await page.keyboard.up("Control")
    await expect.poll(async () => ((await sheet.boundingBox())?.height ?? 0) > box.height).toBe(true)

    const topBefore = (await sheet.boundingBox())!.y
    await page.clock.fastForward(400)
    // 1 回目の大きな下回しは紙を下端までずらすだけでめくらない
    await page.mouse.wheel(0, 2000)
    await expect(pages.nth(0).locator("button")).toHaveAttribute("aria-current", "page")
    await expect.poll(async () => (await sheet.boundingBox())!.y).toBeLessThan(topBefore)

    // 手を止めてからもう一度下へ回すと二枚目へ移る
    await page.clock.fastForward(400)
    await page.mouse.wheel(0, 120)
    await expect(pages.nth(1).locator("button")).toHaveAttribute("aria-current", "page")
  })
})
