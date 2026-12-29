// スライドのページ（@matomezu/slide-page）: ページの slide に置いたアイテム（文字枠・曲線・直線・楕円）を、書いた位置と大きさ・角度で重ねの順に描く。紙の外にはみ出た部分は切る
import { SLIDE, testBinder, testBook, testPage, withSlide } from "../test/lineup"
import { expect, type Page, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { pickFooterMenuTool } from "./helpers/footer-menu"
import { items, onPaper, paper, zoomOf } from "./helpers/paper"
import { selectText } from "./helpers/rich"
import { pickFromMenu } from "./helpers/stage-menu"
import { openFirstBook } from "./helpers/url"

// 文字枠・楕円・直線・曲線を重ねたスライド 1 枚
const SLIDE_BOOK = testBook("b1", "スライド", [
  testBinder(
    "b1-slides",
    "スライド",
    SLIDE,
    withSlide(testPage(SLIDE, "p1", { title: "1" }), [
      {
        id: "t1",
        x: 80,
        y: 60,
        item: "@matomezu/slide:slide-text",
        w: 500,
        h: 80,
        props: { text: "題名のスライド", fontSize: 48 },
      },
      {
        id: "e1",
        x: 120,
        y: 220,
        item: "@matomezu/slide:slide-ellipse",
        w: 260,
        h: 160,
        props: { fill: "#f6c177", stroke: "#b4637a", width: 4 },
      },
      {
        id: "l1",
        x: 460,
        y: 220,
        item: "@matomezu/slide:slide-line",
        w: 300,
        h: 160,
        props: { endHead: "arrow", width: 4, color: "#286983" },
      },
      {
        id: "f1",
        x: 460,
        y: 420,
        item: "@matomezu/slide:slide-curve",
        w: 300,
        h: 120,
        props: {
          points: [
            { x: 0, y: 1, kind: "corner" },
            { x: 0.3, y: 0, kind: "corner" },
            { x: 0.6, y: 0.9, kind: "corner" },
            { x: 1, y: 0.1, kind: "corner" },
          ],
          width: 5,
          color: "#907aa9",
        },
      },
      {
        id: "t2",
        x: 140,
        y: 440,
        item: "@matomezu/slide:slide-text",
        w: 240,
        h: 60,
        props: { text: "傾けた文字", fontSize: 32, rotation: -12, color: "#b4637a" },
      },
      {
        id: "t3",
        x: 900,
        y: 500,
        item: "@matomezu/slide:slide-text",
        w: 400,
        h: 120,
        props: { text: "紙の外にはみ出た文字", fontSize: 40 },
      },
    ]),
  ),
])

test.use({ books: [SLIDE_BOOK] })

test("描画シェイプは書いた位置に描かれ、紙の外にはみ出た部分は切れる", async ({ page }) => {
  await openFirstBook(page)
  const placed = items(page)
  await expect(placed).toHaveCount(6)
  await expect(placed.first()).toHaveText("題名のスライド")
  await expect(page.locator('[data-item="t2"]')).toHaveCSS("transform", /^matrix/) // 角度をかけた枠
  await expect(page.locator('[data-item="t1"]')).toHaveCSS("transform", "none")
})

// ここから操作。16:9 の紙（横 1280）に、アイテムを 1 つ置いたスライド
const EMPTY = testBook("b2", "空のスライド", [
  testBinder(
    "b2-slides",
    "空のスライド",
    SLIDE,
    withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), []),
  ),
])
const WIDE_WIDTH = 1280

// 要素 selector（1 つ）の、描くときの線の色（計算した値）
async function strokeOf(page: Page, selector: string): Promise<string> {
  return page.locator(selector).evaluate(el => getComputedStyle(el).stroke)
}

test("文字枠の角を縦に引くと字ごと大きくなり、右と下の空きは広がらない。引いている間と離したあとで同じ大きさ。元に戻すは 1 回", async ({
  page,
}) => {
  await openFirstBook(page)
  const text = items(page).filter({ hasText: "題名のスライド" })
  await text.click()
  await expect(page.locator("[data-grip]")).toHaveCount(4)
  const z = await zoomOf(page)
  const grip = (await page.locator('[data-grip="bottom-right"]').boundingBox())!
  const from = { x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 }
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x, from.y + 112.6 * z, { steps: 5 })
  // 字 48px の 1 行に合う高さは 63（枠の高さ 80 は、下が空いていた）。幅 500 との和 563 の 0.2 倍だけ引いて字は 1.2 倍。
  // 枠は字の幅が 338 から 406 に、高さが 63 から 75 になった分だけ広がる
  const size = async () => {
    const box = (await text.boundingBox())!
    return [Math.round(box.width / z), Math.round(box.height / z)]
  }
  await expect.poll(size).toEqual([568, 75])
  await page.mouse.up()
  await expect(page.locator("[data-grip]")).toHaveCount(4)
  await expect.poll(size).toEqual([568, 75])
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(size).toEqual([500, 80])
})

test("押してある外形のボタンをもう一度押すと、文字枠の箱が外れる。付けても外しても、字は動かない", async ({ page }) => {
  await openFirstBook(page)
  const text = items(page).filter({ hasText: "題名のスライド" })
  await text.click()
  const form = page.locator("[data-bar]").getByRole("button", { name: "長方形", exact: true })
  await expect(form).toHaveAttribute("aria-pressed", "false")
  const line = async () => {
    const box = (await text.getByText("題名のスライド").first().boundingBox())!
    return [Math.round(box.x), Math.round(box.y)]
  }
  const at = await line()
  await form.click()
  await expect(form).toHaveAttribute("aria-pressed", "true")
  await expect(text.locator("svg")).toHaveCount(1)
  await expect.poll(line).toEqual(at)
  await form.click()
  await expect(form).toHaveAttribute("aria-pressed", "false")
  await expect(text.locator("svg")).toHaveCount(0)
  await expect.poll(line).toEqual(at)
})

test.describe("スライドの操作", () => {
  test.use({ books: [EMPTY] })

  async function draw(page: Page, tool: string, from: [number, number], to: [number, number]) {
    await pickFooterMenuTool(page, tool)
    const at = await onPaper(page, 0, 0)
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    await page.mouse.move(at.x + from[0] * z, at.y + from[1] * z)
    await page.mouse.down()
    await page.mouse.move(at.x + to[0] * z, at.y + to[1] * z, { steps: 6 })
    await page.mouse.up()
    return z
  }

  test("道具を選んでドラッグすると、その四角に置いて選び、バーとつまみが出る。楕円・直線・曲線も置ける", async ({
    page,
  }) => {
    await openFirstBook(page)
    await draw(page, "楕円", [100, 100], [400, 250])
    const e = items(page).first()
    await expect(e).toBeVisible()
    const box = (await e.boundingBox())!
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    expect(Math.abs(box.width / z - 300)).toBeLessThan(3)
    expect(Math.abs(box.height / z - 150)).toBeLessThan(3)
    await expect(page.locator("[data-grip]")).toHaveCount(8)
    await expect(page.locator("[data-bar]")).toBeVisible()
    await draw(page, "直線", [500, 100], [800, 300])
    await pickFooterMenuTool(page, "曲線")
    const curveAt = await onPaper(page, 0, 0)
    const curveZ = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    await page.mouse.click(curveAt.x + 500 * curveZ, curveAt.y + 400 * curveZ)
    await page.mouse.click(curveAt.x + 700 * curveZ, curveAt.y + 500 * curveZ)
    await page.mouse.click(curveAt.x + 620 * curveZ, curveAt.y + 560 * curveZ)
    await page.keyboard.press("Enter")
    await expect(items(page)).toHaveCount(3)
  })

  test("選んで動かす。角のつまみで大きさを変える。回すつまみで回し、「水平に戻す」で戻す", async ({ page }) => {
    await openFirstBook(page)
    const z = await draw(page, "楕円", [100, 100], [400, 250])
    const e = items(page).first()
    const start = (await e.boundingBox())!
    // 動かす
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(start.x + start.width / 2 + 60 * z, start.y + start.height / 2 + 30 * z, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => Math.round(((await e.boundingBox())!.x - start.x) / z)).toBe(60)
    // 右下の角で広げる
    const grip = (await page.locator('[data-grip="bottom-right"]').boundingBox())!
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(grip.x + grip.width / 2 + 100 * z, grip.y + grip.height / 2 + 100 * z, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => Math.round((await e.boundingBox())!.width / z)).toBe(400)
    await expect.poll(async () => Math.round((await e.boundingBox())!.height / z)).toBe(250)
    // 辺を引くと、その向きだけ変わる
    const right = (await page.locator('[data-grip="right"]').boundingBox())!
    await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2)
    await page.mouse.down()
    await page.mouse.move(right.x + right.width / 2 + 80 * z, right.y + right.height / 2, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => Math.round((await e.boundingBox())!.width / z)).toBe(480)
    await expect.poll(async () => Math.round((await e.boundingBox())!.height / z)).toBe(250)
    // 回すつまみで回し、「水平に戻す」で戻す
    const rot = (await page.locator("[data-rotate]").boundingBox())!
    await page.mouse.move(rot.x + rot.width / 2, rot.y + rot.height / 2)
    await page.mouse.down()
    await page.mouse.move(rot.x + rot.width / 2 + 120, rot.y + rot.height / 2 + 160, { steps: 8 })
    await page.mouse.up()
    await expect(e).toHaveCSS("transform", /^matrix/)
    await page.getByRole("button", { name: "水平に戻す" }).click()
    await expect(e).toHaveCSS("transform", "none")
  })

  for (const [tool, shape, same] of [
    ["楕円", "ellipse", "正円"],
    ["長方形", "rect", "正方形"],
  ] as const) {
    test(`${tool}は、ドラッグしている間も${tool}が見え、Ctrl を押していれば${same}で置ける。角のつまみも Ctrl で${same}になる`, async ({
      page,
    }) => {
      await openFirstBook(page)
      await pickFooterMenuTool(page, tool)
      const at = await onPaper(page, 0, 0)
      const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
      await page.mouse.move(at.x + 100 * z, at.y + 100 * z)
      await page.mouse.down()
      await page.mouse.move(at.x + 400 * z, at.y + 250 * z, { steps: 6 })
      // 離す前に、置いたときと同じ見た目が見える（まだ置いていないので、アイテムは無い）
      await expect(items(page)).toHaveCount(0)
      await expect(page.locator(`[data-ghost] ${shape}`)).toHaveCount(1)
      // 要素があるだけでなく、線が描かれている（色がテーマキーの var で、決まらないと none になり見えない）
      expect(await strokeOf(page, `[data-ghost] ${shape}`)).not.toBe("none")
      // Ctrl を押しながら動かすと縦横がそろう（長い方の 300 に揃う）
      await page.keyboard.down("ControlOrMeta")
      await page.mouse.move(at.x + 401 * z, at.y + 250 * z, { steps: 2 })
      await page.mouse.up()
      await page.keyboard.up("ControlOrMeta")
      const e = items(page).first()
      const box = (await e.boundingBox())!
      expect(Math.abs(box.width - box.height)).toBeLessThan(3)
      expect(Math.abs(box.width / z - 300)).toBeLessThan(4)
      // 角のつまみを Ctrl で引くと縦横がそろったまま
      const grip = (await page.locator('[data-grip="bottom-right"]').boundingBox())!
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
      await page.mouse.down()
      await page.keyboard.down("ControlOrMeta")
      await page.mouse.move(grip.x + grip.width / 2 + 100 * z, grip.y + grip.height / 2 + 20 * z, { steps: 5 })
      await page.mouse.up()
      await page.keyboard.up("ControlOrMeta")
      const after = (await e.boundingBox())!
      expect(Math.abs(after.width - after.height)).toBeLessThan(3)
      expect(after.width / z).toBeGreaterThan(380)
    })

    test(`Ctrl を先に押したままドラッグしても、${tool}は${same}で置け、角のつまみも${same}になる`, async ({ page }) => {
      await openFirstBook(page)
      await pickFooterMenuTool(page, tool)
      const at = await onPaper(page, 0, 0)
      const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
      await page.keyboard.down("ControlOrMeta")
      await page.mouse.move(at.x + 100 * z, at.y + 100 * z)
      await page.mouse.down()
      await page.mouse.move(at.x + 400 * z, at.y + 250 * z, { steps: 6 })
      await page.mouse.up()
      await page.keyboard.up("ControlOrMeta")
      const e = items(page).first()
      const box = (await e.boundingBox())!
      expect(Math.abs(box.width - box.height)).toBeLessThan(3)
      expect(Math.abs(box.width / z - 300)).toBeLessThan(4)
      const grip = (await page.locator('[data-grip="bottom-right"]').boundingBox())!
      await page.keyboard.down("ControlOrMeta")
      await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
      await page.mouse.down()
      await page.mouse.move(grip.x + grip.width / 2 + 100 * z, grip.y + grip.height / 2 + 20 * z, { steps: 5 })
      await page.mouse.up()
      await page.keyboard.up("ControlOrMeta")
      const after = (await e.boundingBox())!
      expect(Math.abs(after.width - after.height)).toBeLessThan(3)
      expect(after.width / z).toBeGreaterThan(380)
    })
  }

  test("文字枠・直線・曲線も、置いている間に線が見える", async ({ page }) => {
    await openFirstBook(page)
    const at = await onPaper(page, 0, 0)
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    for (const [tool, shape, y] of [
      ["文字枠", "rect", 50],
      ["直線", "polyline", 250],
    ] as const) {
      await pickFooterMenuTool(page, tool)
      await page.mouse.move(at.x + 100 * z, at.y + y * z)
      await page.mouse.down()
      await page.mouse.move(at.x + 400 * z, at.y + (y + 150) * z, { steps: 6 })
      const ghost = page.locator(`[data-ghost] ${shape}`)
      expect(await strokeOf(page, `[data-ghost] ${shape}`)).not.toBe("none")
      const box = await ghost.evaluate(el => {
        const svg = el.closest("svg")
        return svg ? svg.getBoundingClientRect() : el.getBoundingClientRect()
      })
      expect(box.width).toBeGreaterThan(0)
      expect(box.height).toBeGreaterThan(0)
      await page.mouse.up()
    }
    await pickFooterMenuTool(page, "曲線")
    await page.mouse.click(at.x + 100 * z, at.y + 450 * z)
    await page.mouse.move(at.x + 400 * z, at.y + 600 * z)
    expect(await strokeOf(page, "[data-ghost] path")).not.toBe("none")
    await page.mouse.click(at.x + 400 * z, at.y + 600 * z)
    await page.keyboard.press("Enter")
    // 何も書かなかった文字枠は消え、直線と曲線が残る
    await expect(items(page)).toHaveCount(2)
  })

  test("選んだ曲線の点を押すと消す印が出て、線の上を押すと点が足され、閉じると塗りが出て開くと矢印が出る", async ({
    page,
  }) => {
    await openFirstBook(page)
    const at = await onPaper(page, 0, 0)
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    await pickFooterMenuTool(page, "曲線")
    await page.mouse.click(at.x + 200 * z, at.y + 200 * z)
    await page.mouse.click(at.x + 400 * z, at.y + 360 * z)
    await page.mouse.click(at.x + 620 * z, at.y + 220 * z)
    await page.keyboard.press("Enter")
    await page.locator("[data-slide-layer] [data-curve-point]:not([data-curve-grip])").nth(1).click()
    await expect(page.locator("[data-curve-remove]")).toHaveCount(1)
    // The first span is a cubic through about (74, 79) in the path's box
    await page.locator("[data-slide-layer] [data-curve-line]").click({ position: { x: 74, y: 79 } })
    await expect(page.locator("[data-slide-layer] [data-curve-point]:not([data-curve-grip])")).toHaveCount(4)
    const bar = page.locator("[data-bar]")
    await bar.getByRole("button", { name: "閉じる" }).click()
    await expect(bar.getByRole("button", { name: "塗り" })).toBeVisible()
    await bar.getByRole("button", { name: "開く" }).click()
    await expect(bar.getByRole("button", { name: "塗り" })).toHaveCount(0)
    await expect(bar.getByRole("button", { name: "矢印" })).toBeVisible()
  })

  test("回した曲線の点を動かしても、ほかの点は紙の上に残る", async ({ page }) => {
    await openFirstBook(page)
    const at = await onPaper(page, 0, 0)
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    await pickFooterMenuTool(page, "曲線")
    await page.mouse.click(at.x + 200 * z, at.y + 300 * z)
    await page.mouse.click(at.x + 500 * z, at.y + 300 * z)
    await page.keyboard.press("Enter")
    const curve = page.locator("[data-slide-layer] [data-item]").first()
    await expect(curve).toBeVisible()
    const rot = (await page.locator("[data-rotate]").boundingBox())!
    await page.mouse.move(rot.x + rot.width / 2, rot.y + rot.height / 2)
    await page.mouse.down()
    await page.mouse.move(rot.x + rot.width / 2 + 80, rot.y + rot.height / 2 + 120, { steps: 8 })
    await page.mouse.up()
    await expect(curve).toHaveCSS("transform", /^matrix/)
    const first = page.locator("[data-slide-layer] [data-curve-point]:not([data-curve-grip])").nth(0)
    const second = page.locator("[data-slide-layer] [data-curve-point]:not([data-curve-grip])").nth(1)
    const before = (await first.boundingBox())!
    const handle = (await second.boundingBox())!
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await page.mouse.down()
    await page.mouse.move(handle.x + handle.width / 2 + 30 * z, handle.y + handle.height / 2 + 20 * z, { steps: 6 })
    await page.mouse.up()
    const after = (await first.boundingBox())!
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThan(8)
  })

  test("選んでいない曲線の線を押しても点は増えず、選び直した曲線の Delete は曲線ごと消す", async ({ page }) => {
    await openFirstBook(page)
    const at = await onPaper(page, 0, 0)
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    await pickFooterMenuTool(page, "曲線")
    await page.mouse.click(at.x + 200 * z, at.y + 200 * z)
    await page.mouse.click(at.x + 400 * z, at.y + 360 * z)
    await page.mouse.click(at.x + 620 * z, at.y + 220 * z)
    await page.keyboard.press("Enter")
    await page.locator("[data-slide-layer] [data-curve-point]:not([data-curve-grip])").nth(1).click()
    await expect(page.locator("[data-curve-remove]")).toHaveCount(1)
    await page.mouse.click(at.x + 40 * z, at.y + 40 * z)
    await expect(page.locator("[data-slide-layer] [data-curve-point]")).toHaveCount(0)
    await page.locator("[data-slide-layer] [data-curve-line]").click({ position: { x: 74, y: 79 } })
    await expect(page.locator("[data-slide-layer] [data-curve-point]:not([data-curve-grip])")).toHaveCount(3)
    await page.keyboard.press("Delete")
    await expect(page.locator("[data-slide-layer] [data-item]")).toHaveCount(0)
  })

  test("消す印で点を消しても曲線の選びは残り、描いている途中でほかの道具を選ぶとその道具のまま置ける", async ({
    page,
  }) => {
    await openFirstBook(page)
    const at = await onPaper(page, 0, 0)
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    await pickFooterMenuTool(page, "曲線")
    await page.mouse.click(at.x + 200 * z, at.y + 200 * z)
    await page.mouse.click(at.x + 400 * z, at.y + 360 * z)
    await page.mouse.click(at.x + 620 * z, at.y + 220 * z)
    await page.keyboard.press("Enter")
    await page.locator("[data-slide-layer] [data-curve-point]:not([data-curve-grip])").nth(1).click()
    await page.locator("[data-curve-remove]").click()
    await expect(page.locator("[data-slide-layer] [data-curve-point]:not([data-curve-grip])")).toHaveCount(2)
    await expect(page.locator("[data-bar]")).toBeVisible()
    await page.keyboard.press("Delete")
    await expect(page.locator("[data-slide-layer] [data-item]")).toHaveCount(0)
    await pickFooterMenuTool(page, "曲線")
    await page.mouse.click(at.x + 200 * z, at.y + 500 * z)
    await page.mouse.click(at.x + 360 * z, at.y + 560 * z)
    await pickFooterMenuTool(page, "楕円")
    await expect(page.locator("[data-slide-layer] [data-item]")).toHaveCount(1)
    await page.mouse.move(at.x + 700 * z, at.y + 400 * z)
    await page.mouse.down()
    await page.mouse.move(at.x + 860 * z, at.y + 500 * z, { steps: 5 })
    await page.mouse.up()
    await expect(page.locator("[data-slide-layer] [data-item]")).toHaveCount(2)
  })

  test("描きかけの曲線はページを替えても、描き始めたページに置かれる", async ({ page }) => {
    await openFirstBook(page)
    const at = await onPaper(page, 0, 0)
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    await pickFooterMenuTool(page, "曲線")
    await page.mouse.click(at.x + 200 * z, at.y + 240 * z)
    await page.mouse.click(at.x + 420 * z, at.y + 300 * z)
    await page.getByRole("navigation", { name: "ページ一覧" }).getByRole("button", { name: "ページを足す" }).click()
    await expect(page.locator("[data-slide-layer] [data-item]")).toHaveCount(0)
    await page.locator("[data-page-list] [data-page] button").first().click()
    await expect(page.locator("[data-slide-layer] [data-item]")).toHaveCount(1)
  })

  test("直線を選ぶと、バーで色・太さ・点線・矢印を変えられる。楕円は塗りと枠の太さを変えられる", async ({ page }) => {
    await openFirstBook(page)
    await draw(page, "直線", [200, 200], [600, 400])
    const line = items(page).first()
    const stroke = line.locator("polyline")
    await expect(line.locator("polygon")).toHaveCount(0)
    const bar = page.locator("[data-bar]")
    await bar.getByLabel("太さ").fill("7")
    await bar.getByLabel("太さ").press("Enter")
    await expect(stroke).toHaveAttribute("stroke-width", "7")
    await bar.getByRole("button", { name: "点線" }).click()
    await expect(stroke).toHaveAttribute("stroke-dasharray", /.+/)
    await bar.getByRole("button", { name: "矢印" }).click()
    await expect(line.locator("polygon")).toHaveCount(1)
    await bar.getByRole("button", { name: "色", exact: true }).click()
    await page.getByRole("button", { name: "テーマの色 3" }).click()
    await expect(stroke).not.toHaveAttribute("stroke", "var(--theme-text)")
    // 楕円
    await draw(page, "楕円", [700, 300], [1000, 500])
    const ellipse = items(page).nth(1).locator("ellipse")
    await expect(ellipse).toHaveAttribute("fill", "none")
    await page.locator("[data-bar]").getByRole("button", { name: "塗り" }).click()
    await page.getByRole("button", { name: "テーマの色 2" }).click()
    await expect(ellipse).not.toHaveAttribute("fill", "none")
    const width = page.locator("[data-bar]").getByLabel("太さ")
    await width.fill("0")
    await width.press("Enter")
    await expect(ellipse).toHaveAttribute("stroke", "none")
  })

  test("楕円の枠の色の「なし」を選ぶと枠が描かれず、色を選び直すと戻る（未設定は文字色の枠）", async ({ page }) => {
    await openFirstBook(page)
    await draw(page, "楕円", [700, 300], [1000, 500])
    const ellipse = items(page).first().locator("ellipse")
    await expect(ellipse).toHaveAttribute("stroke", /.+/)
    await expect(ellipse).not.toHaveAttribute("stroke", "none") // 未設定は文字色の枠
    const bar = page.locator("[data-bar]")
    await bar.getByRole("button", { name: "枠の色" }).click()
    await page.getByRole("button", { name: "なし" }).click()
    await expect(ellipse).toHaveAttribute("stroke", "none")
    await page.getByRole("button", { name: "テーマの色 2" }).click()
    await expect(ellipse).not.toHaveAttribute("stroke", "none")
  })

  test("太さは打っている途中から見た目に反映され、元に戻すは 1 回で入力の前に戻る", async ({ page }) => {
    await openFirstBook(page)
    await draw(page, "直線", [200, 200], [600, 400])
    const stroke = items(page).first().locator("polyline")
    const before = await stroke.getAttribute("stroke-width")
    const width = page.locator("[data-bar]").getByLabel("太さ")
    await width.click()
    await width.press("ControlOrMeta+a")
    await width.pressSequentially("12")
    await expect(stroke).toHaveAttribute("stroke-width", "12") // 外へ出る前に反映される
    await width.press("Enter")
    await page.keyboard.press("ControlOrMeta+z")
    await expect(stroke).toHaveAttribute("stroke-width", before ?? "")
  })

  // 道具を選び、ドラッグせず紙の (x, y)（紙の上の px）を 1 回押して、文字枠を置く
  async function putTextAt(page: Page, x: number, y: number) {
    await pickFooterMenuTool(page, "文字枠")
    const at = await onPaper(page, 0, 0)
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    await page.mouse.click(at.x + x * z, at.y + y * z)
    return z
  }

  test("押しただけで置く文字枠は、高さが文字 1 行分、幅が 1 文字より狭い", async ({ page }) => {
    await openFirstBook(page)
    const z = await putTextAt(page, 200, 200)
    await expect(page.getByRole("textbox", { name: "文字枠", includeHidden: true })).toBeFocused()
    const box = (await items(page).first().boundingBox())!
    expect(Math.abs(box.width / z - 12)).toBeLessThan(3)
    expect(Math.abs(box.height / z - 32)).toBeLessThan(3)
  })

  test("何も書かずに終えた文字枠は、何も言わずに消え、元に戻す履歴に残らない", async ({ page }) => {
    await openFirstBook(page)
    await putTextAt(page, 200, 200)
    await expect(page.getByRole("textbox", { name: "文字枠", includeHidden: true })).toBeFocused()
    await page.mouse.click(1, 1) // 何も書かずに外を押す
    await expect(items(page)).toHaveCount(0)
    await expect(page.locator("[role=status]")).toHaveCount(0)
  })

  test("書き直しの途中で Escape を押すと、書いた字と広げた枠を捨てて元の字と大きさに戻る。そのあと書かずに外を押しても、枠は変わらない", async ({
    page,
  }) => {
    await openFirstBook(page)
    await putTextAt(page, 200, 200)
    await page.keyboard.type("ab")
    await page.mouse.click(1, 1)
    const item = items(page).first()
    await expect(item).toHaveText("ab")
    const before = (await item.boundingBox())!
    await item.dblclick()
    await expect(page.getByRole("textbox", { name: "文字枠", includeHidden: true })).toBeFocused()
    await page.keyboard.type("0123456789")
    await expect.poll(async () => (await item.boundingBox())!.width).toBeGreaterThan(before.width + 50)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("textbox", { name: "文字枠", includeHidden: true })).toHaveCount(0)
    await expect(item).toHaveText("ab")
    await expect.poll(async () => (await item.boundingBox())!.width).toBeCloseTo(before.width, 0)
    // 書き直しを始めて、何も書かずに外を押す
    await item.dblclick()
    await expect(page.getByRole("textbox", { name: "文字枠", includeHidden: true })).toBeFocused()
    await page.mouse.click(1, 1)
    await expect(page.getByRole("textbox", { name: "文字枠", includeHidden: true })).toHaveCount(0)
    await expect(item).toHaveText("ab")
    expect((await item.boundingBox())!.width).toBeCloseTo(before.width, 0)
    // 元に戻すと、置いて書いた 1 段が戻る（Escape も、書かずに終えたのも、履歴に残らない）
    await page.keyboard.press("ControlOrMeta+z")
    await expect(items(page)).toHaveCount(0)
  })

  test("選んだ文字枠のバーは枠のすぐ上に右の端をそろえて立ち、書き直している間は文字のバーだけが出る。文字のバーを押しても書き続けられる", async ({
    page,
  }) => {
    await openFirstBook(page)
    await putTextAt(page, 200, 200)
    await page.keyboard.type("ab")
    await page.mouse.click(1, 1)
    const item = items(page).first()
    const box = (await item.boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    const bar = page.locator("[data-bar]")
    const b = (await bar.boundingBox())!
    expect(Math.abs(b.x + b.width - (box.x + box.width))).toBeLessThan(3)
    expect(box.y - (b.y + b.height)).toBeGreaterThanOrEqual(0)
    expect(box.y - (b.y + b.height)).toBeLessThan(12)
    await expect(bar.getByRole("button", { name: "文字色" })).toBeVisible()
    // 書き直す: 描画シェイプの枠・つまみ・バーは消え、文字のバーだけ
    await item.dblclick()
    const editor = page.getByRole("textbox", { name: "文字枠", includeHidden: true })
    await expect(editor).toBeFocused()
    await expect(bar).toHaveCount(0)
    await expect(page.locator("[data-grip]")).toHaveCount(0)
    const textBar = page.getByRole("toolbar", { name: "文字の装飾" })
    await expect(textBar).toBeVisible()
    await textBar.getByRole("button", { name: "太字" }).click()
    await expect(editor).toBeFocused()
    await page.keyboard.type("c")
    await page.mouse.click(1, 1)
    await expect(item).toHaveText("abc")
  })

  test("書き直しの途中でブックがロックされると、書いた字を捨てて書き直しを終え、トーストで 1 回知らせる", async ({
    page,
  }) => {
    await openFirstBook(page)
    await putTextAt(page, 200, 200)
    await page.keyboard.type("ab")
    await page.mouse.click(1, 1)
    const item = items(page).first()
    await expect(item).toHaveText("ab")
    await item.dblclick()
    await expect(page.getByRole("textbox", { name: "文字枠", includeHidden: true })).toBeFocused()
    await page.keyboard.type("cd")
    expect(
      await aiPerform(page, { action: "@matomezu/base:book-lock", args: {}, on: { book: EMPTY.id } }),
    ).toMatchObject({
      ok: true,
    })
    await expect(page.getByRole("textbox", { name: "文字枠", includeHidden: true })).toHaveCount(0)
    await expect(item).toHaveText("ab")
    await expect(page.getByRole("alert")).toHaveCount(1)
    await expect(page.getByRole("alert")).toContainText("書けなくなったので、書いた字を捨てました")
  })

  test("置いたばかりの文字枠で字を書いてから Escape を押すと、文字枠ごと消え、元に戻す履歴に残らない", async ({
    page,
  }) => {
    await openFirstBook(page)
    await putTextAt(page, 200, 200)
    await page.keyboard.type("ab")
    await page.keyboard.press("Escape")
    await expect(items(page)).toHaveCount(0)
    await page.keyboard.press("ControlOrMeta+z")
    await expect(items(page)).toHaveCount(0)
  })

  test("文字枠は文字の幅と高さに寄り、増えれば広がり、減れば縮む。置いて書いて寄せたのは 1 回で戻る", async ({
    page,
  }) => {
    await openFirstBook(page)
    const z = await putTextAt(page, 100, 100)
    const item = items(page).first()
    const width = async () => (await item.boundingBox())!.width / z
    const height = async () => (await item.boundingBox())!.height / z
    await page.keyboard.type("0123456789")
    await expect.poll(width).toBeGreaterThan(100)
    const ten = await width()
    await page.keyboard.type("0123456789")
    await expect.poll(width).toBeGreaterThan(ten + 50)
    await page.keyboard.press("Enter")
    await page.keyboard.type("下の行")
    await expect.poll(height).toBeGreaterThan(55)
    await page.keyboard.press("Backspace")
    await page.keyboard.press("Backspace")
    await page.keyboard.press("Backspace")
    await page.keyboard.press("Backspace")
    await expect.poll(height).toBeLessThan(40) // 行が減れば縮む
    for (let i = 0; i < 10; i++) await page.keyboard.press("Backspace")
    await expect.poll(width).toBeLessThan(ten + 5) // 文字が減れば縮む
    await page.mouse.click(1, 1)
    expect(await width()).toBeLessThan(ten + 5) // 決めたあとも文字に寄ったまま
    await page.keyboard.press("ControlOrMeta+z") // 置いて書いて寄せたのが 1 回で戻る
    await expect(items(page)).toHaveCount(0)
  })

  test("文字に寄せた枠の大きさ（フォントのデータで計算）は、ブラウザの描画と合い、書き換え中も決めたあとも文字が切れず折り返さない", async ({
    page,
  }) => {
    await openFirstBook(page)
    await putTextAt(page, 100, 100)
    await page.keyboard.type("Hello World 日本語のテキスト")
    const area = page.getByRole("textbox", { name: "文字枠", includeHidden: true })
    const clipped = () => area.evaluate(el => el.scrollWidth > el.clientWidth + 1)
    await expect.poll(clipped).toBe(false) // 書き換え中、横にはみ出さない
    await page.mouse.click(1, 1)
    const shown = page.locator("[data-item] div").first()
    const fits = () =>
      shown.evaluate(el => ({
        over: el.scrollWidth > el.clientWidth + 1,
        rows: Math.round(el.scrollHeight / (24 * 1.3)),
      }))
    expect(await fits()).toEqual({ over: false, rows: 1 }) // 決めたあと、1 行のまま切れない
  })

  test("文字枠を書いている間、上の文字の装飾のボックスで選んだ範囲を太字と注意の色にでき、書き終えた文字枠も太字・色で描く", async ({
    page,
  }) => {
    await openFirstBook(page)
    await putTextAt(page, 200, 200)
    const editor = page.getByRole("textbox", { name: "文字枠", includeHidden: true })
    await page.keyboard.type("目標は二倍")
    await selectText(editor, 3, 5)
    // 紙は読み上げに出さないので、隠れた物も含めて探す
    const bar = page.getByRole("toolbar", { name: "文字の装飾", includeHidden: true })
    await bar.getByRole("button", { name: "太字", includeHidden: true }).click()
    await bar.getByRole("button", { name: "注意", includeHidden: true }).click()
    await expect(editor).toHaveText("目標は二倍")
    await expect(editor.locator("[data-bold]")).toHaveText("二倍")
    await page.mouse.click(1, 1)
    await expect(editor).toHaveCount(0)
    const item = items(page).first()
    await expect(item).toHaveText("目標は二倍")
    const span = item.locator("span", { hasText: "二倍" }).last()
    await expect(span).toHaveCSS("font-weight", "700")
    await expect(span).toHaveCSS("color", "rgb(217, 119, 6)")
  })

  test("書き終えた文字枠はダブルクリックで中にカーソルが入って書き直せ、全部消して終えると消える", async ({ page }) => {
    await openFirstBook(page)
    await putTextAt(page, 200, 200)
    await page.keyboard.type("abcd")
    await page.mouse.click(1, 1)
    const item = items(page).first()
    await expect(item).toHaveText("abcd")
    await item.dblclick()
    await expect(page.getByRole("textbox", { name: "文字枠", includeHidden: true })).toBeFocused()
    await page.keyboard.type("ef")
    await page.mouse.click(1, 1)
    await expect(item).toHaveText("abcdef")
    await item.dblclick()
    await page.keyboard.press("ControlOrMeta+a")
    await page.keyboard.press("Delete")
    await page.mouse.click(1, 1)
    await expect(items(page)).toHaveCount(0)
    await page.keyboard.press("ControlOrMeta+z")
    await expect(items(page)).toHaveText("abcdef")
  })

  test("文字枠を書き換えている間、文の中を押すと編集を続けたままキャレットが移り、ドラッグとダブルクリックで字を選べる。枠の外を押すと終わる", async ({
    page,
  }) => {
    await openFirstBook(page)
    await putTextAt(page, 200, 200)
    await page.keyboard.type("hello world")
    const editor = page.getByRole("textbox", { name: "文字枠", includeHidden: true })
    await expect(editor).toBeFocused()
    const box = (await editor.boundingBox())!
    await page.mouse.click(box.x + box.width * 0.35, box.y + box.height / 2)
    await expect(editor).toBeFocused()
    await page.keyboard.type("X")
    await expect(editor).not.toHaveText("hello worldX")
    await expect(editor).toContainText("X")
    const afterClick = (await editor.boundingBox())!
    await page.mouse.move(afterClick.x + 4, afterClick.y + afterClick.height / 2)
    await page.mouse.down()
    await page.mouse.move(afterClick.x + afterClick.width * 0.45, afterClick.y + afterClick.height / 2, { steps: 6 })
    await page.mouse.up()
    await expect(editor).toBeFocused()
    await page.keyboard.type("Q")
    await expect(editor).toContainText("Q")
    await expect(editor).not.toHaveText(/hello world/)
    await editor.dblclick()
    await expect(editor).toBeFocused()
    await page.keyboard.type("Z")
    await expect(editor).toContainText("Z")
    const origin = await onPaper(page, 0, 0)
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    await page.mouse.click(origin.x + 40 * z, origin.y + 40 * z)
    await expect(editor).toHaveCount(0)
    await expect(items(page).first()).toContainText("Z")
    await page.keyboard.press("ControlOrMeta+z")
    await expect(items(page)).toHaveCount(0)
  })

  test("文字枠のバーに角度の入力は無く、「水平に戻す」は角度が付くと押せて、押すと真正面に戻る。楕円も同じで、直線には角度の入力がある", async ({
    page,
  }) => {
    await openFirstBook(page)
    await draw(page, "文字枠", [100, 100], [500, 180])
    await page.keyboard.type("見出し")
    await page.mouse.click(1, 1)
    const t = items(page).first()
    await t.click()
    await expect(page.getByLabel("角度")).toHaveCount(0)
    const level = page.getByRole("button", { name: "水平に戻す" })
    await expect(level).toBeDisabled()
    const rot = (await page.locator("[data-rotate]").boundingBox())!
    await page.mouse.move(rot.x + rot.width / 2, rot.y + rot.height / 2)
    await page.mouse.down()
    await page.mouse.move(rot.x + rot.width / 2 + 120, rot.y + rot.height / 2 + 160, { steps: 8 })
    await page.mouse.up()
    await expect(t).toHaveCSS("transform", /^matrix/)
    await expect(level).toBeEnabled()
    await level.click()
    await expect(t).toHaveCSS("transform", "none")
    await expect(level).toBeDisabled()
    await draw(page, "楕円", [100, 300], [300, 400])
    await expect(page.getByLabel("角度")).toHaveCount(0)
    await expect(page.getByRole("button", { name: "水平に戻す" })).toBeDisabled()
    await draw(page, "直線", [600, 300], [900, 400])
    await expect(page.getByLabel("角度")).toBeVisible()
  })

  test("回すつまみで回せる。文字枠は置いたらそのまま打て、Delete で消せ、元に戻せる", async ({ page }) => {
    await openFirstBook(page)
    await draw(page, "文字枠", [100, 100], [500, 180])
    const editor = page.getByRole("textbox", { name: "文字枠", includeHidden: true })
    await expect(editor).toBeFocused()
    await page.keyboard.type("見出し")
    await page.mouse.click(1, 1) // 外を押して決める
    const t = items(page).first()
    await expect(t).toHaveText("見出し")
    await t.click()
    const rot = (await page.locator("[data-rotate]").boundingBox())!
    await page.mouse.move(rot.x + rot.width / 2, rot.y + rot.height / 2)
    await page.mouse.down()
    await page.mouse.move(rot.x + rot.width / 2 + 120, rot.y + rot.height / 2 + 160, { steps: 8 })
    await page.mouse.up()
    await expect(t).toHaveCSS("transform", /^matrix/)
    await page.keyboard.press("Delete")
    await expect(items(page)).toHaveCount(0)
    await page.keyboard.press("ControlOrMeta+z")
    await expect(items(page)).toHaveCount(1)
  })
})

test.describe("スライドの印刷", () => {
  test.use({ books: [SLIDE_BOOK] })

  test("印刷プレビューに、描画シェイプが載った紙 1 枚が出る", async ({ page }) => {
    await openFirstBook(page)
    await pickFromMenu(page, "印刷プレビュー")
    await expect(page.locator("[data-print-preview]")).toBeVisible()
    await expect(page.locator("[data-sheet]")).toHaveCount(1)
    await expect(page.locator("[data-sheet]").getByText("題名のスライド")).toBeVisible()
    await expect(page.locator("[data-grip]")).toHaveCount(0)
  })
})

test.describe("スライドの印刷の設定", () => {
  const EMPTY = testBook("b1", "スライド", [
    testBinder(
      "b1-slides",
      "スライド",
      SLIDE,
      withSlide(testPage(SLIDE, "p1", { title: "1", settings: { "@matomezu/slide-page:slide-print": "always" } }), []),
    ),
  ])
  test.use({ books: [EMPTY] })

  test("何も無いスライドも、ページの設定が必ずなら 1 枚出る", async ({ page }) => {
    await openFirstBook(page)
    await pickFromMenu(page, "印刷プレビュー")
    await expect(page.locator("[data-print-preview]")).toBeVisible()
    await expect(page.locator("[data-sheet]")).toHaveCount(1)
  })
})

// 中身ごと拡大して描く形（中に文字を書く形）を 1 つ置いたスライド: 枠 230.4 × 96 を、描く大きさ 96 × 40 の 2.4 倍で描く
const SCALED = testBook("b3", "拡大のスライド", [
  testBinder(
    "b3-slides",
    "拡大のスライド",
    SLIDE,
    withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), [
      {
        id: "r",
        item: "@matomezu/shape:shape-rounded",
        x: 100,
        y: 100,
        w: 230.4,
        h: 96,
        scale: 2.4,
        props: { caption: "A" },
      },
    ]),
  ),
])

test.describe("中身ごと拡大して描く形", () => {
  test.use({ books: [SCALED] })

  test("拡大率をかけて描き、角のつまみで中身ごと拡大し、辺のつまみで枠だけを変える", async ({ page }) => {
    await openFirstBook(page)
    const r = page.locator('[data-item="r"]')
    const content = r.locator(":scope > div").first()
    const z = (await paper(page).boundingBox())!.width / WIDE_WIDTH
    await expect.poll(async () => Math.round((await r.boundingBox())!.width / z)).toBe(230)
    await expect(content).toHaveCSS("transform", "matrix(2.4, 0, 0, 2.4, 0, 0)")
    const box = (await r.boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect(page.locator("[data-grip]")).toHaveCount(8)
    // 右下の角で、幅を 2 倍に: 比を保ち、拡大率も 2 倍
    const grip = (await page.locator('[data-grip="bottom-right"]').boundingBox())!
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(grip.x + grip.width / 2 + 230.4 * z, grip.y + grip.height / 2 + 96 * z, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => Math.round((await r.boundingBox())!.width / z)).toBe(461)
    await expect.poll(async () => Math.round((await r.boundingBox())!.height / z)).toBe(192)
    // つまみを動かした量は画面の px に丸まることがある（WebKit）ので、拡大率は小数 1 桁まで比べる
    const scale = () => content.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a)
    await expect.poll(scale).toBeCloseTo(4.8, 1)
    const grown = await scale()
    // 右の辺で広げると、枠だけが変わる（拡大率はそのまま）
    const right = (await page.locator('[data-grip="right"]').boundingBox())!
    await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2)
    await page.mouse.down()
    await page.mouse.move(right.x + right.width / 2 + 100 * z, right.y + right.height / 2, { steps: 5 })
    await page.mouse.up()
    await expect.poll(async () => Math.round((await r.boundingBox())!.width / z)).toBe(561)
    await expect.poll(async () => Math.round((await r.boundingBox())!.height / z)).toBe(192)
    expect(await scale()).toBe(grown)
  })
})

const ALIGN_BOOK = testBook("b-align", "寄せ", [
  testBinder(
    "b-align-slides",
    "寄せ",
    SLIDE,
    withSlide(testPage(SLIDE, "p1", { title: "1", paper: "@matomezu/base:ratio-16x9" }), [
      {
        id: "t-align",
        x: 80,
        y: 80,
        item: "@matomezu/slide:slide-text",
        w: 360,
        h: 180,
        props: { text: "寄せの見本", fontSize: 32, box: { fill: "#ffffff", stroke: "#333333", width: 2 } },
      },
      {
        id: "t-bare",
        x: 480,
        y: 80,
        item: "@matomezu/slide:slide-text",
        w: 360,
        h: 180,
        props: { text: "箱なしの見本", fontSize: 32 },
      },
      {
        id: "c-align",
        x: 80,
        y: 320,
        item: "@matomezu/slide:slide-callout",
        w: 360,
        h: 180,
        props: { text: "吹き出しの見本", fontSize: 32 },
      },
    ]),
  ),
])

test.describe("文字枠の寄せ", () => {
  test.use({ books: [ALIGN_BOOK] })

  async function alignFace(page: Page, id: string, text: string) {
    const item = page.locator(`[data-item="${id}"]`)
    await item.click()
    const bar = page.locator("[data-bar]")
    await expect(bar.getByRole("button", { name: "横の寄せ" })).toBeVisible()
    await expect(bar.getByRole("button", { name: "縦の位置" })).toBeVisible()
    const face = item.locator("div").filter({ hasText: text }).last()
    await expect(face).toHaveCSS("text-align", "left")
    const before = (await face.boundingBox())!
    await bar.getByRole("button", { name: "横の寄せ" }).click()
    await page.getByRole("menuitemradio", { name: "中央" }).click()
    await expect(face).toHaveCSS("text-align", "center")
    await bar.getByRole("button", { name: "縦の位置" }).click()
    await page.getByRole("menuitemradio", { name: "下" }).click()
    await expect.poll(async () => (await face.boundingBox())!.y).toBeGreaterThan(before.y + 20)
  }

  test("バーの横の寄せと縦の位置で、箱の中の字が中央と下に寄る", async ({ page }) => {
    await openFirstBook(page)
    await alignFace(page, "t-align", "寄せの見本")
  })

  test("箱の無い文字枠も、バーの横の寄せと縦の位置で字が中央と下に寄る", async ({ page }) => {
    await openFirstBook(page)
    await alignFace(page, "t-bare", "箱なしの見本")
  })

  test("吹き出しも、バーの横の寄せと縦の位置で字が中央と下に寄る", async ({ page }) => {
    await openFirstBook(page)
    await alignFace(page, "c-align", "吹き出しの見本")
  })

  test("下に寄せた文字枠は、書き直している間も字が下に寄る", async ({ page }) => {
    await openFirstBook(page)
    const item = page.locator('[data-item="t-align"]')
    await item.click()
    await page.locator("[data-bar]").getByRole("button", { name: "縦の位置" }).click()
    await page.getByRole("menuitemradio", { name: "下" }).click()
    await item.dblclick()
    const editor = page.getByRole("textbox", { name: "文字枠", includeHidden: true })
    await expect(editor).toBeFocused()
    await expect
      .poll(async () => editor.evaluate(el => parseFloat(getComputedStyle(el).paddingTop)))
      .toBeGreaterThan(40)
  })
})
