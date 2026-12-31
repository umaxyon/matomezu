import { drawingPage, testBook } from "../test/lineup"
import { expect, test } from "./fixtures"
import { aiWrite } from "./helpers/ai"
import { openFirstBook } from "./helpers/url"

test.use({
  books: [
    testBook("b1", "構成図", [
      drawingPage("p1", {
        items: [
          {
            id: "a",
            item: "@matomezu/box:shape-nest-box",
            x: 150,
            y: 180,
            w: 240,
            h: 210,
            props: { vAlign: "top" },
            blocks: [{ id: "aa", text: "サブネット A" }],
          },
          {
            id: "b",
            item: "@matomezu/box:shape-nest-box",
            x: 398,
            y: 180,
            w: 240,
            h: 210,
            props: { vAlign: "top" },
            blocks: [{ id: "bb", text: "サブネット B", align: "right" }],
          },
          { id: "lb", item: "@matomezu/shape:shape-circle", x: 720, y: 120, w: 80, h: 80, props: { caption: "LB" } },
        ],
      }),
    ]),
  ],
})
test("縁を指定し、角から辺を移動して外す", async ({ page }, info) => {
  await openFirstBook(page)
  const a = page.locator('[data-shape][data-item="a"]')
  const b = page.locator('[data-shape][data-item="b"]')
  const lb = page.locator('[data-shape][data-item="lb"]')
  await expect(lb).toBeVisible()
  const box = (await a.boundingBox())!
  const other = await b.boundingBox()
  const x = box.x + box.width,
    y = box.y
  await lb.click({ button: "right" })
  await page.getByText("縁に付ける", { exact: true }).click()
  await page.mouse.move(x, y)
  await expect(page.locator('[data-edge-pick="true"]')).toBeVisible()
  await page.screenshot({ path: info.outputPath("pick.png") })
  await page.mouse.click(x, y)
  await expect(a.locator('[data-item="lb"]')).toHaveCount(1)
  const center = async () => {
    const r = (await lb.boundingBox())!
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  }
  await expect.poll(async () => Math.abs((await center()).x - x)).toBeLessThan(2)
  expect(await b.boundingBox()).toEqual(other)
  await page.mouse.move(x + 100, y - 40)
  await page.screenshot({ path: info.outputPath("attached.png") })
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 6, y + box.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect.poll(async () => Math.abs((await center()).y - y - box.height / 2)).toBeLessThan(2)
  await page.mouse.move(x + 120, y - 60)
  await page.screenshot({ path: info.outputPath("moved.png") })
  const here = await center()
  await page.mouse.click(here.x, here.y, { button: "right" })
  await page.getByText("縁から外す", { exact: true }).click()
  await page.mouse.click(box.x + box.width / 2, y - 80)
  await expect(a.locator('[data-item="lb"]')).toHaveCount(0)
  await expect(lb).toBeVisible()
  await page.screenshot({ path: info.outputPath("detached.png") })
})

test("内包ボックスの左上にサービスアイコンを付け、変更して外す", async ({ page }, info) => {
  await openFirstBook(page)
  const a = page.locator('[data-shape][data-item="a"]')
  const lb = page.locator('[data-shape][data-item="lb"]')
  await expect(a).toBeVisible()
  const box = (await a.boundingBox())!
  const text = a.locator('[data-block="aa"]')
  const original = (await text.boundingBox())!
  await lb.click({ button: "right" })
  await page.getByText("縁に付ける", { exact: true }).click()
  await page.mouse.click(box.x + 6, box.y)
  await expect(a.locator('[data-item="lb"]')).toHaveCount(1)
  const edit = async () => {
    await a.click({ button: "right", position: { x: 100, y: 130 } })
    await page.getByRole("menuitem", { name: "設定" }).click()
  }
  const button = (name: string) => page.getByRole("dialog").getByRole("button", { name, exact: true })
  await edit()
  await button("選ぶ").click()
  await page.getByRole("searchbox").fill("VPC")
  await button("VPC").click()
  await button("確定").click()
  const icon = a.locator("img").first()
  await expect(icon).toBeVisible()
  await expect.poll(async () => (await icon.boundingBox())!.x).toBeCloseTo(box.x, 0)
  const before = await icon.getAttribute("src")
  const image = (await icon.boundingBox())!
  expect(image.y).toBeCloseTo(box.y, 0)
  expect(image.width / box.width).toBeCloseTo(24 / 240, 2)
  expect((await text.boundingBox())!.x).toBeGreaterThan(image.x + image.width)
  const moved = (await lb.boundingBox())!
  expect(moved.y >= image.y + image.height - 0.1 || moved.x >= original.x + 80).toBe(true)
  await page.mouse.move(10, 10)
  await page.screenshot({ path: info.outputPath("box-icon.png") })
  await edit()
  await page.screenshot({ path: info.outputPath("box-icon-edit.png") })
  await button("変更").click()
  await page.getByRole("searchbox").fill("Subnet")
  await expect(button("Private Subnet")).toBeVisible()
  await page.screenshot({ path: info.outputPath("box-icon-choose.png") })
  await button("Public Subnet").click()
  await button("確定").click()
  await expect(icon).toBeVisible()
  await expect(icon).not.toHaveAttribute("src", before!)
  await edit()
  await button("外す").click()
  await button("確定").click()
  await expect(icon).toHaveCount(0)
  expect(await text.boundingBox()).toEqual(original)
})

test.describe("囲み用のサービスアイコン", () => {
  const icons = [
    ["aws-cloud", "AWS Cloud", "#242f3e"],
    ["aws-account", "AWS Account", "#cc1879"],
    ["region", "Region", "#007f8b"],
    ["vpc", "VPC", "#8352d1"],
    ["public-subnet", "Public Subnet", "#699e16"],
    ["private-subnet", "Private Subnet", "#008d83"],
  ] as const
  test.use({
    books: [
      testBook("b1", "構成図", [
        drawingPage("p1", {
          items: icons.map(([icon, text, color], i) => ({
            id: icon,
            item: "@matomezu/box:shape-nest-box",
            x: 100 + (i % 3) * 212,
            y: 120 + Math.floor(i / 3) * 122,
            w: 192,
            h: 102,
            props: { icon: `@matomezu/aws-icons:${icon}`, fillMode: "outline", outlineWidth: 2, color },
            blocks: [{ id: `name-${icon}`, text, align: "left" }],
          })),
        }),
      ]),
    ],
  })
  test("6 種類とも枠の外端にそろい、子のない箱でも名前は上に並ぶ", async ({ page }, info) => {
    await openFirstBook(page)
    for (const [icon] of icons) {
      const box = page.locator(`[data-shape][data-item="${icon}"]`)
      const picture = box.locator("img")
      await expect(picture).toBeVisible()
      await expect.poll(() => picture.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
      const frame = (await box.boundingBox())!
      const image = (await picture.boundingBox())!
      const name = (await box.locator("[data-block]").boundingBox())!
      expect(image.x).toBeCloseTo(frame.x, 1)
      expect(image.y).toBeCloseTo(frame.y, 1)
      expect(name.x).toBeGreaterThan(image.x + image.width)
      expect(name.y).toBeLessThan(image.y + image.height)
    }
    await page.screenshot({ path: info.outputPath("six-icons.png") })
  })
  test("色合わせは枠線だけで、押した時の色を保存し、絵の変更に追従しない", async ({ page }, info) => {
    await openFirstBook(page)
    const box = page.locator('[data-shape][data-item="vpc"]')
    const line = () => box.locator("[data-valign]").evaluate(el => getComputedStyle(el, "::after").borderTopColor)
    const edit = async () => {
      await box.click({ button: "right" })
      await page.getByRole("menuitem", { name: "設定" }).click()
    }
    const dialog = page.getByRole("dialog")
    const button = (name: string) => dialog.getByRole("button", { name, exact: true })
    const match = button("アイコンの色に合わせる")
    await edit()
    const before = await line()
    await match.click()
    await expect.poll(line).toBe("rgb(140, 79, 255)")
    await page.screenshot({ path: info.outputPath("match.png") })
    await button("キャンセル").click()
    await expect.poll(line).toBe(before)
    await edit()
    await match.click()
    await button("確定").click()
    await edit()
    await button("変更").click()
    await page.getByRole("searchbox").fill("Public Subnet")
    await button("Public Subnet").click()
    await button("確定").click()
    await expect.poll(line).toBe("rgb(140, 79, 255)")
    await edit()
    await match.click()
    await expect.poll(line).toBe("rgb(122, 161, 22)")
    await button("確定").click()
    await edit()
    await dialog.getByText("中まで塗る").click()
    await expect(match).toHaveCount(0)
    await dialog.getByText("枠線だけ").click()
    await button("変更").click()
    await page.getByRole("searchbox").fill("Lambda")
    await button("Lambda").click()
    await expect(button("変更")).toBeVisible()
    await expect(match).toHaveCount(0)
  })
  test("暗い紙の AWS Cloud は白に合わせ、明るい紙に変えても白を保つ", async ({ page }) => {
    await openFirstBook(page)
    const sheet = page.locator("[data-paper-surface]").first()
    await aiWrite(page, {
      action: "@matomezu/base:page-update",
      on: { page: "p1" },
      args: { settings: { "@matomezu/base:page-paper-color": "#101e2b" } },
    })
    await expect(sheet).toHaveCSS("background-color", "rgb(16, 30, 43)")
    const box = page.locator('[data-shape][data-item="aws-cloud"]')
    await box.click({ button: "right" })
    await page.getByRole("menuitem", { name: "設定" }).click()
    await page.getByRole("button", { name: "アイコンの色に合わせる" }).click()
    await page.getByRole("button", { name: "確定", exact: true }).click()
    const line = () => box.locator("[data-valign]").evaluate(el => getComputedStyle(el, "::after").borderTopColor)
    await expect.poll(line).toBe("rgb(255, 255, 255)")
    await aiWrite(page, {
      action: "@matomezu/base:page-update",
      on: { page: "p1" },
      args: { settings: { "@matomezu/base:page-paper-color": null } },
    })
    await expect(sheet).toHaveCSS("background-color", "rgb(255, 255, 255)")
    await expect.poll(line).toBe("rgb(255, 255, 255)")
  })
})
