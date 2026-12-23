import { drawingPage, testBook } from "../test/lineup"
import { expect, test } from "./fixtures"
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
