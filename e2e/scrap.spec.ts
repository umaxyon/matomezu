// スクラップ: 紙の右クリックの「スクラップを切り抜く」で、範囲（はじめはページ全体）を決めてスクラップトレイに入れると、書庫がスクラップトレイ（書庫のシステムフォルダ）で開き、サムネイルが並ぶ。
// サムネイルを押すと、書庫が引っ込み、ページ全体を収める倍率になってスクラップルックのダイアログが開く。絵を掴んで紙の上で離すと、その値のスクラップボックスが置かれ、中に元のページの箱が見える。
// 置いても、スクラップトレイには残る。置けないブックの上では、スクラップルックは見るだけ（元のページを開く・消す）。
// 置いたスクラップボックスをダブルクリックするとタイプの設定のダイアログが開き、枠線を切り替えられる。大きさは、四隅のつまみで比を保って変える
import { drawingPage, MARKDOWN, SLIDE, TREE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, test } from "./fixtures"
import { addBox, items, onPaper, paper } from "./helpers/paper"
import { carryTo, cutWholePage, libraryTree, lookDialog, openScrapTray, thumbs } from "./helpers/scrap"
import { bookScreenUrl, openFirstBook } from "./helpers/url"

// ページの id はブックをまたいで重ならない（スクラップはページの id だけで指す）。共有の見本はどのブックも p1 なので、ここでは自分のブックを置く
test.use({
  books: [testBook("scrap-book", "まとめ図の構想", [drawingPage("scrap-page")])],
})

test("切り抜くと書庫がスクラップトレイで開き、サムネイルからスクラップルックを開いて紙へ運んで置ける。紙の外で離せばダイアログに戻り、置けたら倍率だけ戻る。置いてもスクラップトレイに残る。角のつまみで比を保って大きさを変えられ、ダブルクリックで枠線を直せる", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await addBox(page, 200, 150, "元の箱")
  await cutWholePage(page)
  await expect(thumbs(page)).toHaveCount(1)
  await expect(thumbs(page).first()).toContainText("まとめ図の構想 › ページ 1")

  // サムネイルを押すと、書庫が引っ込み、置ける形のスクラップルックが開く
  const before = (await paper(page).boundingBox())!
  await thumbs(page).first().click()
  await expect(lookDialog(page).getByRole("button", { name: "スクリーンに戻る" })).toBeVisible()
  await expect(libraryTree(page)).toHaveCount(0)

  // 紙の外で離すと、ダイアログに戻る
  await carryTo(page, { x: 5, y: 5 })
  await expect(lookDialog(page).getByRole("button", { name: "スクリーンに戻る" })).toBeVisible()

  // 紙の上で離すと置かれる（中に元の箱の字が見える）。ダイアログは戻らず、倍率は開く前に戻り、書庫は引っ込んだまま
  await carryTo(page, await onPaper(page, 250, 300))
  const placed = items(page).filter({ has: page.locator('[data-scrap="shown"]') })
  await expect(placed).toHaveCount(1)
  await expect(placed).toContainText("元の箱")
  await expect(lookDialog(page)).toHaveCount(0)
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

  // ダブルクリックでタイプの設定のダイアログ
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

// スクラップルックの絵の大きさ（紙に対する比。ダイアログの間と置いたあとで倍率が違うので、紙の幅で割って比べる）
async function lookRatio(page: import("@playwright/test").Page) {
  const pic = (await lookDialog(page).locator("[data-scrap-look-picture]").boundingBox())!
  return pic.width / (await paper(page).boundingBox())!.width
}

// スクラップルックの角のつまみ corner を (dx, dy) 引く
async function pullGrip(page: import("@playwright/test").Page, corner: string, dx: number, dy: number) {
  const grip = (await lookDialog(page).locator(`[data-scrap-look-grip="${corner}"]`).boundingBox())!
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(grip.x + grip.width / 2 + dx, grip.y + grip.height / 2 + dy, { steps: 4 })
  await page.mouse.up()
}

test("書庫のツリーでスクラップトレイの中を出すと、スクラップがページの名前で並ぶ。押すとサムネイルに印が付き、Enter でスクラップルックが開き、書庫の検索でも見つかり、Delete で確かめて消せる", async ({
  page,
}) => {
  await openFirstBook(page)
  await cutWholePage(page)
  const tree = libraryTree(page)
  await tree.getByRole("button", { name: "スクラップトレイ の中を出す" }).click()
  const row = tree.locator("[data-shown-row]")
  await expect(row).toHaveCount(1)
  await expect(row).toHaveText("まとめ図の構想 › ページ 1")

  // 押すと選ばれ、右のサムネイルに印が付く。右クリックのメニューは出ない
  await row.click()
  await expect(row).toHaveAttribute("aria-pressed", "true")
  await expect(thumbs(page).first()).toHaveAttribute("aria-pressed", "true")
  await row.click({ button: "right" })
  await expect(page.getByRole("menu")).toHaveCount(0)

  // Enter で、サムネイルを押したのと同じスクラップルックが開く（置ける形）。［スクリーンに戻る］で書庫に戻る
  await row.focus()
  await page.keyboard.press("Enter")
  const back = lookDialog(page).getByRole("button", { name: "スクリーンに戻る" })
  await expect(back).toBeVisible()
  await back.click()
  await expect(lookDialog(page)).toHaveCount(0)
  await expect(tree).toBeVisible()

  // 書庫の検索で、名前から見つかる
  const field = page.getByRole("textbox", { name: "名前で検索" })
  await field.fill("› ページ 1")
  await page.keyboard.press("Enter")
  const found = page.getByRole("list", { name: "見つかった物" })
  await expect(found.getByRole("button")).toHaveText([/まとめ図の構想 › ページ 1/])
  await field.fill("")
  await page.keyboard.press("Enter")

  // Delete で確かめて消すと、ツリーの行もサムネイルも無くなる
  await row.click()
  await page.keyboard.press("Delete")
  const ask = page.getByRole("alertdialog", { name: "このスクラップをトレイから消しますか？" })
  await ask.getByRole("button", { name: "スクラップを消す" }).click()
  await expect(row).toHaveCount(0)
  await expect(thumbs(page)).toHaveCount(0)
})

test("スクラップルックの角のつまみで置く大きさを変えると、絵は置いたときに見える大きさで、置くとその大きさで置かれる。紙より大きくはならない", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await addBox(page, 200, 150, "元の箱")
  await cutWholePage(page)
  await thumbs(page).first().click()
  await expect(lookDialog(page).getByRole("button", { name: "スクリーンに戻る" })).toBeVisible()

  // 開いた時は紙の半分。右下の角を内へ引くと、比を保って小さくなる
  const opened = await lookRatio(page)
  expect(opened).toBeCloseTo(0.5, 1)
  await pullGrip(page, "1,1", -30, -5)
  await expect.poll(() => lookRatio(page)).toBeLessThan(opened - 0.05)
  const pic = (await lookDialog(page).locator("[data-scrap-look-picture]").boundingBox())!
  const ratio = await lookRatio(page)

  // 置くと、ダイアログで見えていた紙に対する大きさで置かれ、比も保つ
  await carryTo(page, await onPaper(page, 250, 300))
  const placed = items(page).filter({ has: page.locator('[data-scrap="shown"]') })
  await expect(placed).toHaveCount(1)
  await expect
    .poll(async () => (await placed.boundingBox())!.width / (await paper(page).boundingBox())!.width)
    .toBeCloseTo(ratio, 2)
  const box = (await placed.boundingBox())!
  expect(Math.abs(box.width / box.height - pic.width / pic.height)).toBeLessThan(0.02)

  // もう一度開いて外へ大きく引くと、紙の大きさで止まる（開き直すと、紙の半分に戻っている）
  await openScrapTray(page)
  await thumbs(page).first().click()
  await expect(lookDialog(page).getByRole("button", { name: "スクリーンに戻る" })).toBeVisible()
  expect(await lookRatio(page)).toBeCloseTo(0.5, 1)
  // 紙の大きさはダイアログに収まらないので縮めて見せ、その割合を添える
  await pullGrip(page, "1,1", 400, 400)
  const shrunk = lookDialog(page).locator("[data-scrap-look-shrunk]")
  await expect(shrunk).toBeVisible()
  const percent = Number((await shrunk.textContent())!.match(/(\d+)%/)![1])
  expect((await lookRatio(page)) / (percent / 100)).toBeCloseTo(1, 1)
})

test("スクラップルックの［スクリーンに戻る］は書庫と倍率を戻し、［キャンセル］と Esc はブックに残って倍率だけを戻す。可変ページのトグルは押すとページを変える", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openFirstBook(page)
  await cutWholePage(page)
  const before = (await paper(page).boundingBox())!.width
  const width = async () => (await paper(page).boundingBox())!.width

  await thumbs(page).first().click()
  await lookDialog(page).getByRole("button", { name: "スクリーンに戻る" }).click()
  await expect(lookDialog(page)).toHaveCount(0)
  await expect(libraryTree(page)).toBeVisible()
  await expect.poll(width).toBeCloseTo(before, 0)

  await thumbs(page).first().click()
  await lookDialog(page).getByRole("button", { name: "キャンセル" }).click()
  await expect(lookDialog(page)).toHaveCount(0)
  await expect(libraryTree(page)).toHaveCount(0)
  await expect.poll(width).toBeCloseTo(before, 0)

  await openScrapTray(page)
  await thumbs(page).first().click()
  const grows = lookDialog(page).locator("[data-scrap-look-grows]")
  await expect(grows).not.toBeChecked()
  await grows.click()
  await expect(grows).toBeChecked()
  await page.keyboard.press("Escape")
  await expect(lookDialog(page)).toHaveCount(0)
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

  test("ページタブの右クリックで切り抜くと、測ってから描いた文書が見え、置けないブックの上では見るだけのスクラップルックで、図面に置くと中に文書が見える", async ({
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
    // マークダウンには置けないので、スクラップルックは見るだけ
    await thumbs(page).first().click()
    const look = lookDialog(page)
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

    // 置けないブックの上で書庫からスクラップトレイを開き、見るだけのスクラップルックでスクラップを消せる（置いた物はそのまま）
    await page.getByRole("button", { name: "置き場所: 書庫" }).click()
    await libraryTree(page).first().waitFor()
    await page
      .getByRole("list", { name: /の中身/ })
      .getByRole("button", { name: "スクラップトレイ", exact: true })
      .dblclick()
    await thumbs(page).first().click()
    await lookDialog(page).getByRole("button", { name: "スクラップを消す" }).click()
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
    const pic = (await lookDialog(page).locator("[data-scrap-look-picture]").boundingBox())!
    await page.mouse.move(pic.x + pic.width / 2, pic.y + pic.height / 2)
    await page.mouse.down()
    await expect(lookDialog(page)).toBeHidden()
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
    await expect(lookDialog(page)).toHaveCount(0)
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

test.describe("HTML のページ", () => {
  // 文書の左上と、紙 1 枚の高さより下に、目印の箱。スクラップは文書の上の座標で切り抜く（印刷の上下の余白は入らない）
  const html = `<!doctype html><html><head><style>body{margin:0} .mark{height:60px;background:rgb(200,0,0)} .gap{height:1440px}</style></head><body>
<div id="top" class="mark">上の目印</div><div class="gap"></div><div id="low" class="mark">下の目印</div></body></html>`
  const scrapBox = (id: string, y: number) => ({
    id,
    item: "@matomezu/scrap:shape-scrap-box",
    x: 40,
    y: 40 + (y > 0 ? 200 : 0),
    props: { page: "scrap-html-page", area: { x: 0, y, w: 300, h: 100 }, scale: 1 },
  })
  test.use({
    books: [
      [
        testBook("scrap-html", "文書", [
          testPage("@matomezu/html:html", "scrap-html-page", { title: "文書", orientation: "portrait", html }),
        ]),
        testBook("scrap-html-to", "置き先", [
          drawingPage("scrap-html-to-page", { items: [scrapBox("s-top", 0), scrapBox("s-low", 1500)] }),
        ]),
      ],
      {},
    ],
  })

  test("範囲を名指したスクラップは、文書のその所を左上から描く。紙 1 枚の高さより下の所も切れずに見える", async ({
    page,
  }) => {
    await page.goto(bookScreenUrl("scrap-html-to"))
    for (const [id, mark] of [
      ["s-top", "#top"],
      ["s-low", "#low"],
    ] as const) {
      const frame = page.locator(`[data-item="${id}"] [data-scrap="shown"]`)
      await expect(frame).toBeVisible()
      const target = frame.locator("iframe").contentFrame().locator(mark)
      await expect(target).toBeVisible()
      const outer = await frame.boundingBox()
      const inner = await target.boundingBox()
      // 目印の上端が、スクラップの枠の上端に来る（上に余白が入れば、その分だけ下にずれる）
      expect(Math.abs((inner?.y ?? 0) - (outer?.y ?? 0))).toBeLessThan(2)
      expect(Math.abs((inner?.x ?? 0) - (outer?.x ?? 0))).toBeLessThan(2)
    }
  })
})

test.describe("マークダウンの 2 枚目より下", () => {
  const text = `${Array.from({ length: 60 }, (_, i) => `段落 ${i + 1} の字です。`).join("\n\n")}\n\n## 下の目印\n\n終わり。`
  // 紙 1 枚の高さ（1123）より下を、広く切り抜く
  const area = { x: 0, y: 1200, w: 400, h: 1400 }
  test.use({
    books: [
      [
        testBook("scrap-md-long", "長い文書", [
          testPage(MARKDOWN, "scrap-md-long-page", { title: "長い本文", orientation: "portrait", text }),
        ]),
        testBook("scrap-md-long-to", "置き先", [
          drawingPage("scrap-md-long-to-page", {
            items: [
              {
                id: "s-md",
                item: "@matomezu/scrap:shape-scrap-box",
                x: 20,
                y: 20,
                props: { page: "scrap-md-long-page", area, scale: 0.5 },
              },
            ],
          }),
        ]),
      ],
      {},
    ],
  })

  test("範囲を名指したスクラップは、ステージに描いた文書の座標のとおりに描く", async ({ page }) => {
    // ステージに描いた文書の上での目印の位置（紙の上の px。ペインの倍率で割る）
    await page.goto(bookScreenUrl("scrap-md-long"))
    const doc = page.locator("article").filter({ hasText: "段落 1 の字" }).first()
    const heading = doc.getByRole("heading", { name: "下の目印" })
    await heading.scrollIntoViewIfNeeded()
    const box = (await doc.boundingBox())!
    const at = (await heading.boundingBox())!
    const onStage = (at.y - box.y) / (box.width / 794)
    expect(onStage).toBeGreaterThan(area.y)
    expect(onStage).toBeLessThan(area.y + area.h)
    // スクラップの中の目印の位置を、文書の上の px に戻す（枠の幅は範囲の幅 × 倍率 × ステージの倍率）
    await page.goto(bookScreenUrl("scrap-md-long-to"))
    const frame = page.locator('[data-item="s-md"] [data-scrap="shown"]')
    const mark = frame.getByRole("heading", { name: "下の目印" })
    await expect(mark).toBeVisible()
    const outer = (await frame.boundingBox())!
    const inner = (await mark.boundingBox())!
    const inScrap = area.y + (inner.y - outer.y) / (outer.width / area.w)
    expect(Math.abs(inScrap - onStage)).toBeLessThan(3)
  })
})

test.describe("長い文書のページ全体を切り抜く", () => {
  const text = Array.from({ length: 70 }, (_, i) => `段落 ${i + 1}。文書全体の高さを確かめます。`).join("\n\n")
  test.use({
    books: [
      [
        testBook("scrap-md-whole", "長い本文", [
          testPage(MARKDOWN, "scrap-md-whole-page", { title: "本文", orientation: "portrait", text }),
        ]),
      ],
      {},
    ],
  })

  test("切り抜き枠が測定後の文書全体を覆う", async ({ page }) => {
    await page.goto(bookScreenUrl("scrap-md-whole"))
    await page.getByRole("tab", { name: "本文" }).click({ button: "right" })
    await page.getByRole("menu").getByRole("menuitem", { name: "スクラップを切り抜く" }).click()
    const cut = page.getByRole("dialog", { name: "スクラップを切り抜く" })
    const area = cut.locator("[data-scrap-area]")
    await expect(area).toBeVisible()
    const picture = cut.locator("[class*=picture]")
    await expect.poll(async () => (await area.boundingBox())?.height).toBeGreaterThan(320)
    const crop = await area.boundingBox()
    const full = await picture.boundingBox()
    expect(crop).not.toBeNull()
    expect(full).not.toBeNull()
    expect(Math.abs(crop!.x - full!.x)).toBeLessThan(2)
    expect(Math.abs(crop!.y - full!.y)).toBeLessThan(2)
    expect(Math.abs(crop!.height - full!.height)).toBeLessThan(2)
  })
})
