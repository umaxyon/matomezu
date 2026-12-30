// プロジェクトのインポート: ファイルを選ぶと、確かめている間は進み具合の棒を出し、入っている物を見せる。［入れ替える］のあとは、している事と棒だけを出し、
// 書き込みを始める前なら［やめる］で何も変えずに終わり、書き込んでいる間はやめられない
import { readFileSync } from "node:fs"
import { expect, type Page, test } from "./fixtures"
import { aiPerform } from "./helpers/ai"
import { storedRecords } from "./helpers/stored"
import { addProject } from "./helpers/taskboard"
import { CONTROL_CENTER_URL } from "./helpers/url"

const PROJECT = "@matomezu/taskboard:project"
const TICKET = "@matomezu/taskboard:ticket"

// 足したプロジェクトをエクスポートした zip と、そのプロジェクトの id
async function exported(page: Page): Promise<{ project: string; zip: Buffer }> {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(CONTROL_CENTER_URL)
  const { project } = await addProject(page) // id の頭だけ
  const { id } = (await storedRecords<{ id: string }>(page.request, PROJECT)).find(p => p.id.startsWith(project))!
  await page.locator(`[data-board="${id}"]`).getByRole("button", { name: "プロジェクト設定" }).click()
  const settings = page.getByRole("dialog", { name: "プロジェクト設定" })
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    settings.getByRole("button", { name: "エクスポート" }).click(),
  ])
  const zip = readFileSync(await download.path())
  await settings.getByRole("button", { name: "キャンセル" }).click()
  await expect(settings).toHaveCount(0)
  return { project: id, zip }
}

// ［インポート］を押して zip を選ぶ
async function choose(page: Page, zip: Buffer) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "プロジェクトのインポート" }).click(),
  ])
  await chooser.setFiles({ name: "p.zip", mimeType: "application/zip", buffer: zip })
  return page.getByRole("dialog", { name: "プロジェクトのインポート" })
}

test("インポートは、進み具合の棒を出し、入れる前ならやめると何も変わらず、終わると閉じる", async ({ page }) => {
  const { project, zip } = await exported(page)
  await aiPerform(page, {
    action: "@matomezu/taskboard:ticket-add",
    args: { project, name: "ファイルに無いチケット", lane: "unsorted" },
  })
  const added = async () =>
    (await storedRecords<{ name: string; project: string }>(page.request, TICKET)).filter(t => t.project === project)
      .length
  expect(await added()).toBe(1)

  // 下見の間
  let look = () => {}
  const looking = new Promise<void>(resolve => {
    look = resolve
  })
  await page.route("**/api/archive/preview?*", async route => {
    await looking
    await route.continue()
  })
  const dialog = await choose(page, zip)
  const replace = dialog.getByRole("button", { name: "入れ替える" })
  await expect(dialog.getByRole("progressbar", { name: "ファイルを確かめています" })).toBeVisible()
  await expect(dialog.getByRole("button", { name: "インポート" })).toBeDisabled()
  look()
  await expect(replace).toBeEnabled()
  await expect(dialog.getByRole("progressbar")).toHaveCount(0)

  // 入れる前にやめる
  await page.route("**/api/archive/import?*", () => {}) // 常駐に届く前
  await replace.click()
  await expect(dialog.getByRole("progressbar", { name: "入れる前の確かめをしています" })).toBeVisible()
  await expect(dialog.getByText("入っている物")).toHaveCount(0)
  await expect(replace).toBeDisabled()
  await dialog.getByRole("button", { name: "やめる" }).click()
  await expect(dialog).toHaveCount(0)
  expect(await added()).toBe(1)

  // 入れ終えると閉じ、ファイルに無い物は消えている
  await page.unroute("**/api/archive/import?*")
  const again = await choose(page, zip)
  await again.getByRole("button", { name: "入れ替える" }).click()
  await expect(again).toHaveCount(0)
  expect(await added()).toBe(0)
})

test("書き込んでいる間は、［やめる］も Escape も効かない", async ({ page }) => {
  const { zip } = await exported(page)
  const dialog = await choose(page, zip)
  await expect(dialog.getByRole("button", { name: "入れ替える" })).toBeEnabled()
  // 書き込みの途中で止めたHTTP レスポンス（本文を少しずつ返すのは page.route ではできないので、窓の fetch を替える）
  await page.evaluate(() => {
    const real = window.fetch
    const held = async (...[input, init]: Parameters<typeof fetch>) => {
      if (!String(input).includes("api/archive/import")) return real(input, init)
      const encoder = new TextEncoder()
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(encoder.encode('{"step":"writing","percent":90}\n'))
            Object.assign(window, {
              finishImport: () => {
                c.enqueue(encoder.encode('{"ok":true}\n'))
                c.close()
              },
            })
          },
        }),
      )
    }
    window.fetch = Object.assign(held, real)
  })
  await dialog.getByRole("button", { name: "入れ替える" }).click()
  const bar = dialog.getByRole("progressbar", { name: "書き込んでいます" })
  await expect(bar).toHaveAttribute("aria-valuenow", "90")
  await expect(dialog.getByRole("button", { name: "やめる" })).toBeDisabled()
  await page.keyboard.press("Escape")
  await expect(bar).toBeVisible()
  await page.mouse.click(5, 5) // ダイアログの外側
  await expect(bar).toBeVisible()
  await page.evaluate(() => (window as unknown as { finishImport: () => void }).finishImport())
  await expect(dialog).toHaveCount(0)
})

test("受け付けない画像があれば、抜いて入れる枚数と画像のある所を 1 行に 1 つずつ出し、そのまま入れられる", async ({
  page,
}, info) => {
  const { zip } = await exported(page)
  const places = ["M-0012 一", "M-0034 二", "M-0051 三", "M-0052 四", "M-0060 五", "M-0061 六"]
  await page.route("**/api/archive/preview*", async route => {
    const response = await route.fetch()
    const lines = (await response.text()).trimEnd().split("\n")
    const answer = JSON.parse(lines.pop()!) as { preview: object }
    Object.assign(answer.preview, { leftOutImages: { count: 7, places } })
    await route.fulfill({ response, body: `${[...lines, JSON.stringify(answer)].join("\n")}\n` })
  })
  const dialog = await choose(page, zip)
  await expect(
    dialog.getByText("この matomezu が受け付けない画像 7 枚は、抜いてインポートします", { exact: true }),
  ).toBeVisible()
  const list = dialog.getByRole("list", { name: "画像のある所" })
  await expect(list.getByRole("listitem")).toHaveText(places)
  expect(await list.evaluate(e => e.scrollHeight > e.clientHeight)).toBe(true)
  await dialog.screenshot({ path: info.outputPath("left-out.png") })
  await dialog.getByRole("button", { name: "入れ替える" }).click()
  await expect(dialog).toHaveCount(0)
})

test("プロジェクトアーカイブでないファイルは、今までの文で断る", async ({ page }) => {
  await page.goto(CONTROL_CENTER_URL)
  const dialog = await choose(page, Buffer.from("not a zip"))
  await expect(dialog.getByText("プロジェクトアーカイブのファイルではありません", { exact: true })).toBeVisible()
})
