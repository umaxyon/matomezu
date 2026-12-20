// ミニマップ（base/minimap）: 下の行に乗ると上がるフッタメニューのものと、右ボタンの長押しのアイコンから出すもの。
// 見えている範囲の四角をドラッグすると、紙がついて動く
import { expect, type Page, test } from "./fixtures"
import { footerMenu } from "./helpers/footer-menu"
import { paper, settled } from "./helpers/paper"
import { openFirstBook } from "./helpers/url"

const seen = (page: Page, where: "footer-menu" | "picker") =>
  page.locator(`[data-minimap=${where}] [data-minimap-seen]`)

// Ctrl+ホイールを 100 回したときの倍率（回した量に合わせて滑らかに変える。base/zoom の wheelZoom）
const WHEEL_100 = 1.16

// 拡大縮小の移りの途中で測った紙の位置と幅を、窓に置く所
type MidOfZoom = { midOfZoom: Promise<{ x: number; width: number }> }

test("左下の道具の切り替えはミニマップを出すフッタメニューの裏に隠れる", async ({ page }) => {
  await openFirstBook(page)
  const wheel = page.getByRole("button", { name: "選択ツール" })
  const close = page.getByRole("button", { name: "スクリーンを閉じる" })
  const at = (await wheel.boundingBox())!
  const footerStart = (await close.boundingBox())!
  expect(at.x).toBeGreaterThanOrEqual(footerStart.x)
  expect(at.x + at.width / 2).toBeLessThan(footerStart.x + footerStart.width)
  expect(footerStart.y - (at.y + at.height)).toBeGreaterThanOrEqual(0)
  expect(footerStart.y - (at.y + at.height)).toBeLessThan(20)
  const hit = () =>
    wheel.evaluate(
      (button, point) => {
        const target = document.elementFromPoint(point.x, point.y)
        const menu = target?.closest('[data-open="true"][aria-hidden="false"]')
        return { wheel: button.contains(target), footer: !!menu?.querySelector("[data-minimap=footer-menu]") }
      },
      { x: at.x + at.width / 2, y: at.y + at.height / 2 },
    )
  await expect.poll(hit).toEqual({ wheel: true, footer: false })
  await footerMenu(page)
  await expect.poll(hit).toEqual({ wheel: false, footer: true })
})

test("フッタメニューの行の左端に拡大縮小、その真上にミニマップが出る。四角をドラッグすると紙が動き、フッタメニューから出ても下がらない", async ({
  page,
}) => {
  await openFirstBook(page)
  await expect(paper(page)).toBeVisible()
  const trigger = page.locator('[data-book-name] button[aria-haspopup="menu"]').first()
  await footerMenu(page)
  const map = page.locator("[data-minimap=footer-menu]")
  await expect(map.getByRole("img", { name: "ミニマップ" })).toBeVisible()
  // ミニマップは拡大縮小の真上に、同じ幅で付いている
  const zoom = (await page.getByTitle("倍率").first().boundingBox())!
  const m = (await map.boundingBox())!
  expect(zoom.y).toBeGreaterThan(m.y + m.height - 2)
  expect(zoom.x).toBeLessThan(m.x + m.width)
  const before = (await paper(page).boundingBox())!.y
  // 四角をつかんで、フッタメニューの外（紙の上）まで動かしても下がらない
  await seen(page, "footer-menu").hover() // 上がり終えるまで待つ
  const box = (await seen(page, "footer-menu").boundingBox())!
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 15, { steps: 5 })
  await expect.poll(async () => (await paper(page).boundingBox())!.y).toBeLessThan(before - 20)
  const p = (await paper(page).boundingBox())!
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 2, { steps: 5 })
  await expect(trigger).toHaveAttribute("aria-expanded", "true")
  await page.mouse.up()
  await page.mouse.move(p.x + p.width / 2, p.y + p.height / 3)
  await expect(trigger).toHaveAttribute("aria-expanded", "false")
})

test("フッタメニューの拡大縮小で倍率が変わる", async ({ page }) => {
  await openFirstBook(page)
  await expect(paper(page)).toBeVisible()
  await footerMenu(page)
  const level = page.getByTitle("倍率").first()
  await expect(level).toHaveText("100%")
  await page.getByRole("button", { name: "拡大" }).first().click()
  await footerMenu(page)
  await expect(level).toHaveText("110%")
})

test("右ボタンの長押しで、右プレスメニューと一緒にミニマップが出る。ドラッグで紙が動き、アイコンとミニマップから離れると閉じる", async ({
  page,
}) => {
  await openFirstBook(page)
  const p = (await paper(page).boundingBox())!
  const at = { x: p.x + 400, y: p.y + 300 }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down({ button: "right" })
  const picker = page.getByRole("toolbar", { name: "右プレスメニュー" })
  await expect(picker).toBeVisible()
  await page.mouse.up({ button: "right" })
  await expect(page.locator("[data-minimap=picker]")).toBeVisible()
  await expect(picker.getByRole("button", { name: "ハンドツール" })).toBeVisible()
  await expect(picker.getByRole("button", { name: "ミニマップ" })).toHaveCount(0)
  const before = (await paper(page).boundingBox())!.y
  // ドラッグしている間は、ミニマップの外へ出ても閉じない
  const box = (await seen(page, "picker").boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 200, { steps: 8 })
  await expect(page.locator("[data-minimap=picker]")).toBeVisible()
  await page.mouse.up()
  await expect.poll(async () => (await paper(page).boundingBox())!.y).toBeLessThan(before - 20)
  // ミニマップの中で動かしても閉じず、枠から離れると閉じる
  const map = (await page.locator("[data-minimap=picker]").boundingBox())!
  await page.mouse.move(map.x + 20, map.y + 20, { steps: 3 })
  await expect(page.locator("[data-minimap=picker]")).toBeVisible()
  await page.mouse.move(map.x + 20, map.y - 150, { steps: 5 })
  await expect(picker).toHaveCount(0)
})

test("右ボタンの長押しのミニマップの下の帯で拡大縮小する（10% ずつ、30〜180%、端では押せない）。初めの位置に戻すと 100%、ページ全体を収めると紙が表示領域に入る。Ctrl+ホイールは滑らかに、Home キーでも戻る", async ({
  page,
}) => {
  await openFirstBook(page)
  let p = (await paper(page).boundingBox())!
  await page.mouse.move(p.x + 400, p.y + 300)
  await page.mouse.down({ button: "right" })
  const picker = page.getByRole("toolbar", { name: "右プレスメニュー" })
  await expect(picker).toBeVisible()
  await page.mouse.up({ button: "right" })
  const map = page.locator("[data-minimap=picker]")
  const level = map.getByTitle("倍率")
  const width = async () => (await paper(page).boundingBox())!.width
  await expect(level).toHaveText("100%")
  // URL の場所で開いたので、初めの位置には合わせていない。戻すと、紙の幅が余白ごとは入らないので、100% のまま左右の真ん中
  await map.getByRole("button", { name: "初めの位置に戻す" }).click()
  await expect(level).toHaveText("100%")
  await expect(map.getByRole("button", { name: "初めの位置に戻す" })).toBeDisabled()
  const middle = async () => {
    const s = (await page.locator("section[data-tool]").first().boundingBox())!
    const b = (await paper(page).boundingBox())!
    return Math.abs(b.x - s.x - (s.x + s.width - b.x - b.width))
  }
  await expect.poll(middle).toBeLessThanOrEqual(1)
  p = (await paper(page).boundingBox())!
  await map.getByRole("button", { name: "拡大" }).click()
  await expect(level).toHaveText("110%")
  await expect.poll(width).toBeCloseTo(p.width * 1.1, 0)
  for (const _ of Array(7)) await map.getByRole("button", { name: "拡大" }).click()
  await expect(level).toHaveText("180%")
  await expect(map.getByRole("button", { name: "拡大" })).toBeDisabled()
  for (const _ of Array(15)) await map.getByRole("button", { name: "縮小" }).click()
  await expect(level).toHaveText("30%")
  await expect(map.getByRole("button", { name: "縮小" })).toBeDisabled()
  await map.getByRole("button", { name: "初めの位置に戻す" }).click()
  await expect(level).toHaveText("100%")
  await expect.poll(width).toBeCloseTo(p.width, 0)
  // ページ全体を収める: 紙が表示領域（ステージ）に入り、収めた見え方ではもう押せない
  await map.getByRole("button", { name: "ページ全体を収める" }).click()
  await expect(map.getByRole("button", { name: "ページ全体を収める" })).toBeDisabled()
  const stage = (await page.locator("section[data-tool]").first().boundingBox())!
  // 収める拡大縮小はなめらかに動くので、上の端と下の端がどちらもステージに入るまで待つ
  await expect
    .poll(async () => {
      const fitted = (await paper(page).boundingBox())!
      return fitted.y >= stage.y && fitted.y + fitted.height <= stage.y + stage.height
    })
    .toBe(true)
  await map.getByRole("button", { name: "初めの位置に戻す" }).click()
  await expect.poll(width).toBeCloseTo(p.width, 0)
  // Ctrl+ホイールはポインタの下の紙の点を動かさない
  await page.keyboard.press("Escape")
  await expect(map).toHaveCount(0)
  const at = { x: p.x + 300, y: p.y + 200 }
  await page.mouse.move(at.x, at.y)
  await page.keyboard.down("ControlOrMeta")
  await page.mouse.wheel(0, -100)
  await page.keyboard.up("ControlOrMeta")
  // 幅と同じく、紙の点の位置も動き終わるまで待つ
  await expect.poll(width).toBeCloseTo(p.width * WHEEL_100, 0)
  await expect.poll(async () => (at.x - (await paper(page).boundingBox())!.x) / WHEEL_100).toBeCloseTo(at.x - p.x, 0)
  await expect.poll(async () => (at.y - (await paper(page).boundingBox())!.y) / WHEEL_100).toBeCloseTo(at.y - p.y, 0)
  await page.keyboard.press("Home")
  await expect.poll(width).toBeCloseTo(p.width, 0)
})

test("拡大縮小はなめらかに移り、途中でもポインタの下の紙の点は動かない。ずらすときはなめらかにしない", async ({
  page,
}) => {
  await openFirstBook(page)
  const p = (await paper(page).boundingBox())!
  const at = { x: p.x + 300, y: p.y + 200 }
  await page.mouse.move(at.x, at.y)
  // 移りが始まったら、すぐ止めて途中（200ms の半ば）に進め、その場で測る。紙は 200ms 経つと移りを外す（useZoomMotion）ので、
  // 止めてから別の呼び出しで測ると、重いときは外れて終わりの幅になっている
  await paper(page).evaluate(el => {
    ;(window as unknown as MidOfZoom).midOfZoom = new Promise(resolve =>
      el.addEventListener("transitionrun", function run(e) {
        if (e.target !== el) return
        el.removeEventListener("transitionrun", run)
        for (const a of el.getAnimations()) {
          a.pause()
          a.currentTime = 100
        }
        const r = el.getBoundingClientRect()
        resolve({ x: r.x, width: r.width })
      }),
    )
  })
  await page.keyboard.down("ControlOrMeta")
  await page.mouse.wheel(0, -100)
  await page.keyboard.up("ControlOrMeta")
  const mid = await page.evaluate(() => (window as unknown as MidOfZoom).midOfZoom)
  expect(mid.width).toBeGreaterThan(p.width + 1)
  expect(mid.width).toBeLessThan(p.width * WHEEL_100 - 1)
  const k = mid.width / p.width
  expect(at.x - mid.x).toBeCloseTo((at.x - p.x) * k, 0)
  await paper(page).evaluate(el => {
    for (const a of el.getAnimations()) a.play()
  })
  await expect.poll(async () => (await paper(page).boundingBox())!.width).toBeCloseTo(p.width * WHEEL_100, 0)
  await expect(paper(page)).not.toHaveCSS("transition-duration", "0.2s")
})

test("フッタメニューの拡大縮小の帯とミニマップの上でホイールを回すと（Ctrl 無しでも）、倍率が滑らかに変わり、ページはスクロールしない。紙の上のホイールは紙をずらす", async ({
  page,
}) => {
  await openFirstBook(page)
  await expect(paper(page)).toBeVisible()
  await footerMenu(page)
  const level = page.getByTitle("倍率").first()
  await expect(level).toHaveText("100%")
  // フッタメニューが上がりきる（帯が動かなくなる）まで待つ
  await settled(page, level)
  const bar = (await level.boundingBox())!
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2)
  await page.mouse.wheel(0, -100)
  await expect(level).toHaveText(`${Math.round(WHEEL_100 * 100)}%`)
  await page.mouse.wheel(0, 100)
  await expect(level).toHaveText("100%")
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  // ミニマップの上のホイールも拡大縮小する
  const map = (await page.locator("[data-minimap=footer-menu]").boundingBox())!
  await page.mouse.move(map.x + map.width / 2, map.y + map.height / 2)
  await page.mouse.wheel(0, -100)
  await expect(level).toHaveText(`${Math.round(WHEEL_100 * 100)}%`)
  await page.mouse.wheel(0, 100)
  await expect(level).toHaveText("100%")
  // 紙の上のホイールは紙をずらし、倍率は変えない
  const p = (await paper(page).boundingBox())!
  await page.mouse.move(p.x + 300, p.y + 200)
  await page.mouse.wheel(0, 200)
  await expect.poll(async () => (await paper(page).boundingBox())!.y).toBeLessThan(p.y - 20)
  await footerMenu(page)
  await expect(level).toHaveText("100%")
})
