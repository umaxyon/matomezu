// スクラップ: 紙の右クリックの「スクラップを切り抜く」で、範囲（はじめはページ全体）を決めてスクラップトレイに入れると、書庫がスクラップトレイ（書庫のシステムフォルダ）で開き、サムネイルが並ぶ。
// サムネイルを押すと、書庫が引っ込み、ページ全体を収める倍率になってプレビューのダイアログが開く。絵を掴んで紙の上で離すと、その値のスクラップボックスが置かれ、中に元のページの箱が見える。
// 置いても、スクラップトレイには残る。置けないブックの上では、プレビューは見るだけ（元のページを開く・消す）。
// 置いたスクラップボックスをダブルクリックすると設定のダイアログが開き、枠線を切り替えられる。大きさは、四隅のつまみで比を保って変える
import { drawingPage, MARKDOWN, SLIDE, TREE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, test } from "./fixtures"
import { addBox, items, onPaper, paper } from "./helpers/paper"
import { carryTo, cutWholePage, libraryTree, openScrapTray, previewDialog, thumbs } from "./helpers/scrap"
import { bookScreenUrl, openFirstBook } from "./helpers/url"

// ページの id はブックをまたいで重ならない（スクラップはページの id だけで指す）。共有の見本はどのブックも p1 なので、ここでは自分のブックを置く
test.use({
  books: [testBook("scrap-book", "まとめ図の構想", [drawingPage("scrap-page")])],
})

test("切り抜くと書庫がスクラップトレイで開き、サムネイルからプレビューを開いて紙へ運んで置ける。紙の外で離せばダイアログに戻り、置けたら倍率だけ戻る。置いてもスクラップトレイに残る。角のつまみで比を保って大きさを変えられ、ダブルクリックで枠線を直せる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await addBox(page, 200, 150, "元の箱")
  await cutWholePage(page)
  await expect(thumbs(page)).toHaveCount(1)
  await expect(thumbs(page).first()).toContainText("まとめ図の構想 › ページ 1")

  // サムネイルを押すと、書庫が引っ込み、置ける形のプレビューが開く
  const before = (await paper(page).boundingBox())!
  await thumbs(page).first().click()
  await expect(previewDialog(page).getByRole("button", { name: "スクリーンに戻る" })).toBeVisible()
  await expect(libraryTree(page)).toHaveCount(0)

  // 紙の外で離すと、ダイアログに戻る
  await carryTo(page, { x: 5, y: 5 })
  await expect(previewDialog(page).getByRole("button", { name: "スクリーンに戻る" })).toBeVisible()

  // 紙の上で離すと置かれる（中に元の箱の字が見える）。ダイアログは戻らず、倍率は開く前に戻り、書庫は引っ込んだまま
  await carryTo(page, await onPaper(page, 250, 300))
  const placed = items(page).filter({ has: page.locator('[data-scrap="shown"]') })
  await expect(placed).toHaveCount(1)
  await expect(placed).toContainText("元の箱")
  await expect(previewDialog(page)).toHaveCount(0)
  await expect.poll(async () => (await paper(page).boundingBox())!.width).toBeCloseTo(before.width, 0)
  await expect(libraryTree(page)).toHaveCount(0)
  // ページ全体の切り抜きは、紙の幅・高さの半分に収めて置かれる
  const sheet = (await paper(page).boundingBox())!
  const first = (await placed.boundingBox())!
  expect(first.width).toBeLessThanOrEqual(sheet.width / 2 + 2)
  expect(first.width).toBeGreaterThan(sheet.width / 2 - 4)

  // 選ぶと、つまみは四隅だけ。左上の角を内へ引くと、右下の角を止めて、比を保ったまま小さくなる
  await placed.click()
  await expect(placed.locator("[data-grip]")).toHaveCount(4)
  const small = (await placed.boundingBox())!
  const corner = (await placed.locator('[data-grip="top-left"]').boundingBox())!
  await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2)
  await page.mouse.down()
  await page.mouse.move(corner.x + corner.width / 2 + 120, corner.y + corner.height / 2 + 10, { steps: 4 })
  // 引いている間も、その大きさで見える（右下は動かない）
  await expect.poll(async () => (await placed.boundingBox())!.width).toBeLessThan(small.width - 60)
  const dragging = (await placed.boundingBox())!
  expect(Math.abs(dragging.x + dragging.width - (small.x + small.width))).toBeLessThan(2)
  expect(Math.abs(dragging.y + dragging.height - (small.y + small.height))).toBeLessThan(2)
  await page.mouse.up()
  await expect.poll(async () => (await placed.boundingBox())!.width).toBeLessThan(small.width - 60)
  const grown = (await placed.boundingBox())!
  expect(Math.abs(grown.width / grown.height - small.width / small.height)).toBeLessThan(0.02)

  // ダブルクリックで設定のダイアログ
  await placed.dblclick()
  const edit = page.getByRole("dialog", { name: "スクラップの設定" })
  // 枠線は初めは引いてあり、スイッチを切ると消える（自分のページを写しているので、中に写った自分の枠線もある）
  await expect(placed.locator("[data-scrap-line]").first()).toBeVisible()
  await edit.getByRole("switch", { name: "枠線" }).click()
  await edit.getByRole("button", { name: "OK" }).click()
  await expect(edit).toBeHidden()
  await expect(placed.locator("[data-scrap-line]")).toHaveCount(0)

  // フッタのボタンで書庫をスクラップトレイで開くと、置いたスクラップも残っている
  await openScrapTray(page)
  await expect(thumbs(page)).toHaveCount(1)
})

test("プレビューの［スクリーンに戻る］は書庫と倍率を戻し、［キャンセル］と Esc はブックに残って倍率だけを戻す。可変ページのトグルは押すとページを変える", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await cutWholePage(page)
  const before = (await paper(page).boundingBox())!.width
  const width = async () => (await paper(page).boundingBox())!.width

  await thumbs(page).first().click()
  await previewDialog(page).getByRole("button", { name: "スクリーンに戻る" }).click()
  await expect(previewDialog(page)).toHaveCount(0)
  await expect(libraryTree(page)).toBeVisible()
  await expect.poll(width).toBeCloseTo(before, 0)

  await thumbs(page).first().click()
  await previewDialog(page).getByRole("button", { name: "キャンセル" }).click()
  await expect(previewDialog(page)).toHaveCount(0)
  await expect(libraryTree(page)).toHaveCount(0)
  await expect.poll(width).toBeCloseTo(before, 0)

  await openScrapTray(page)
  await thumbs(page).first().click()
  const grows = previewDialog(page).locator("[data-scrap-preview-grows]")
  await expect(grows).not.toBeChecked()
  await grows.click()
  await expect(grows).toBeChecked()
  await page.keyboard.press("Escape")
  await expect(previewDialog(page)).toHaveCount(0)
  await expect(libraryTree(page)).toHaveCount(0)
})

test.describe("マークダウンのページ", () => {
  test.use({
    // 2 冊の並びは、値と設定の組 [値, {}] で渡す（そのままだと 2 冊目を設定と読む）
    books: [
      [
        testBook("scrap-md", "メモ", [
          testPage(MARKDOWN, "scrap-md-page", {
            title: "本文",
            orientation: "portrait",
            text: "# 見出しの字\n\n本文の字です。",
          }),
        ]),
        testBook("scrap-to", "置き先", [drawingPage("scrap-to-page")]),
      ],
      {},
    ],
  })

  test("ページタブの右クリックで切り抜くと、測ってから描いた文書が見え、置けないブックの上では見るだけのプレビューで、図面に置くと中に文書が見える", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto(bookScreenUrl("scrap-md"))
    await page.getByRole("tab", { name: "本文" }).click({ button: "right" })
    await page.getByRole("menu").getByRole("menuitem", { name: "スクラップを切り抜く" }).click()
    const cut = page.getByRole("dialog", { name: "スクラップを切り抜く" })
    await expect(cut.locator("[data-scrap-area]")).toBeVisible()
    await expect(cut).toContainText("見出しの字")
    await cut.getByRole("button", { name: "トレイに入れる" }).click()
    await expect(cut).toBeHidden()
    // 置けないブックでも、書庫はスクラップトレイで開く。スクラップトレイを開くボタンは出ない
    await expect(thumbs(page)).toHaveCount(1)
    await expect(page.locator("[data-scrap-tray-opener]")).toHaveCount(0)
    // マークダウンには置けないので、プレビューは見るだけ
    await thumbs(page).first().click()
    const look = previewDialog(page)
    await expect(look.getByRole("button", { name: "元のページを開く" })).toBeVisible()
    await expect(look.getByRole("button", { name: "スクリーンに戻る" })).toHaveCount(0)
    await look.getByRole("button", { name: "閉じる" }).click()
    await expect(look).toHaveCount(0)

    await page.goto(bookScreenUrl("scrap-to"))
    await openScrapTray(page)
    await thumbs(page).first().click()
    await carryTo(page, await onPaper(page, 300, 200))
    const placed = items(page).filter({ has: page.locator('[data-scrap="shown"]') })
    await expect(placed).toHaveCount(1)
    await expect(placed).toContainText("本文の字です。")
    // 右クリックの「元のページを開く」で、マークダウンのページへ移る
    await placed.click({ button: "right" })
    await page.getByRole("menu").getByRole("menuitem", { name: "元のページを開く" }).click()
    await expect(page.getByRole("tab", { name: "本文" })).toBeVisible()

    // 置けないブックの上で書庫からスクラップトレイを開き、見るだけのプレビューでスクラップを消せる（置いた物はそのまま）
    await page.getByRole("button", { name: "置き場所: 書庫" }).click()
    await libraryTree(page).first().waitFor()
    await page
      .getByRole("list", { name: /の中身/ })
      .getByRole("button", { name: "スクラップトレイ", exact: true })
      .dblclick()
    await thumbs(page).first().click()
    await previewDialog(page).getByRole("button", { name: "スクラップを消す" }).click()
    const confirm = page.getByRole("alertdialog", { name: "このスクラップをトレイから消しますか？" })
    await confirm.getByRole("button", { name: "スクラップを消す" }).click()
    await expect(thumbs(page)).toHaveCount(0)
  })
})

test.describe("ツリーのページ", () => {
  test.use({
    books: [
      testBook("scrap-tree", "木", [
        testPage(TREE, "scrap-tree-page", { root: { id: "r", caption: "根の字", children: [] } }),
      ]),
    ],
  })

  test("紙の右クリックから切り抜ける", async ({ page }) => {
    await page.goto(bookScreenUrl("scrap-tree"))
    const empty = await onPaper(page, 900, 600)
    await page.mouse.click(empty.x, empty.y, { button: "right" })
    await page.getByRole("menu").getByRole("menuitem", { name: "スクラップを切り抜く" }).click()
    const cut = page.getByRole("dialog", { name: "スクラップを切り抜く" })
    await expect(cut).toContainText("根の字")
  })
})

test.describe("スライドに置くスクラップ", () => {
  // 2 つのブックの並びは、Playwright が値と設定の組と読むので、値を組で渡す
  test.use({
    books: [
      [
        testBook("scrap-book", "まとめ図の構想", [drawingPage("scrap-page")]),
        testBook("slide-scrap-book", "発表", [
          testBinder(
            "slide-scrap-slides",
            "スライド",
            SLIDE,
            withSlide(testPage(SLIDE, "slide-scrap-p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), []),
          ),
        ]),
      ],
      { option: true },
    ] as never,
  })

  test("スクラップトレイから運んで離した所に置け、選ぶと角のつまみだけで回すつまみは無く、角を引くと比を保つ", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await openFirstBook(page)
    await addBox(page, 200, 150, "元の箱")
    await cutWholePage(page)

    await page.goto(bookScreenUrl("slide-scrap-book"))
    await openScrapTray(page)
    await thumbs(page).first().click()
    // 運んでいる間は、紙と同じく、足す印のポインタと、ポインタから左上へ離した所に置く大きさの点線の箱。離すとその箱の所に置く
    const pic = (await previewDialog(page).locator("[data-scrap-preview-picture]").boundingBox())!
    await page.mouse.move(pic.x + pic.width / 2, pic.y + pic.height / 2)
    await page.mouse.down()
    await expect(previewDialog(page)).toBeHidden()
    const at = await onPaper(page, 100, 80)
    await page.mouse.move(at.x, at.y, { steps: 6 })
    const layer = page.locator("[data-slide-layer]")
    await expect(layer).toHaveCSS("cursor", "copy")
    const ghost = layer.locator("[data-ghost]")
    await expect(ghost).toHaveCount(1)
    const shown = (await ghost.boundingBox())!
    expect(shown.x).toBeLessThan(at.x)
    expect(shown.y).toBeLessThan(at.y)
    // 置いたあとは倍率が戻るので、点線の箱の所は紙の上の割合で比べる
    const sheetThen = (await paper(page).boundingBox())!
    const ratio = (b: { x: number; y: number; width: number }, on: { x: number; y: number; width: number }) => ({
      x: (b.x - on.x) / on.width,
      y: (b.y - on.y) / on.width,
      w: b.width / on.width,
    })
    const want = ratio(shown, sheetThen)
    await page.mouse.up()
    const placed = items(layer).filter({ has: page.locator('[data-scrap="shown"]') })
    await expect(placed).toHaveCount(1)
    await expect(placed).toContainText("元の箱")
    await expect(ghost).toHaveCount(0)
    await expect(previewDialog(page)).toHaveCount(0)
    const box = (await placed.boundingBox())!
    const got = ratio(box, (await paper(page).boundingBox())!)
    expect(Math.abs(got.x - want.x)).toBeLessThan(0.01)
    expect(Math.abs(got.y - want.y)).toBeLessThan(0.01)
    expect(Math.abs(got.w - want.w)).toBeLessThan(0.01)

    // 置くと選ばれている: つまみは四隅だけで、回すつまみと水平に戻すは無い
    await expect(layer.locator("[data-grip]")).toHaveCount(4)
    await expect(layer.locator("[data-rotate]")).toHaveCount(0)
    await expect(page.getByRole("button", { name: "水平に戻す" })).toHaveCount(0)

    // 右下の角を引くと、比を保ったまま大きくなる
    const corner = (await layer.locator('[data-grip="bottom-right"]').boundingBox())!
    await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2)
    await page.mouse.down()
    await page.mouse.move(corner.x + corner.width / 2 + 120, corner.y + corner.height / 2 + 10, { steps: 4 })
    await page.mouse.up()
    await expect.poll(async () => (await placed.boundingBox())!.width).toBeGreaterThan(box.width + 60)
    const grown = (await placed.boundingBox())!
    expect(Math.abs(grown.width / grown.height - box.width / box.height)).toBeLessThan(0.03)
  })
})

test.describe("開いていないページのスクラップ", () => {
  test.use({
    books: [
      [
        testBook("scrap-from", "元", [drawingPage("scrap-from-page")]),
        testBook("scrap-other", "ほか", [drawingPage("scrap-other-page")]),
      ],
      {},
    ],
  })

  test("切り抜き元のページをどこにも開いていない窓でも、スクラップトレイに元のページの中身が見える", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto(bookScreenUrl("scrap-from"))
    await addBox(page, 200, 150, "元の箱")
    await cutWholePage(page)
    await expect(thumbs(page)).toHaveCount(1)
    // ほかのブックだけを開いた窓で、スクラップトレイを開く
    await page.goto(bookScreenUrl("scrap-other"))
    await openScrapTray(page)
    await expect(thumbs(page).first().locator('[data-scrap="shown"]')).toContainText("元の箱")
  })
})
